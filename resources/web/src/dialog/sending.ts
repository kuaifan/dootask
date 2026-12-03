/**
 * 发送消息：先在列表里插入本地临时消息，提交成功后换成服务端返回的消息
 * - 临时消息只在内存里，ID 从一个很大的随机数开始递增（排在真实消息后面）；没有 created_at，气泡显示发送中
 * - 文本：超过 5000 字时临时消息显示加载占位；md 格式发纯文本；无声发送带 silence
 * - 编辑：不插临时消息，图片地址换回 {{RemoteURL}} 后带 update_id 提交
 * - 文本、语音失败：临时消息标记失败并留着数据，点失败图标可重新发送或取消发送
 * - 文件：单个大小上限取系统设置 file_upload_limit（MB）；≥ 10MB 分片上传；上传时临时消息带进度，失败弹窗提示并移除
 * - App 相册里最近的照片：由原生直接上传（没有进度），失败同文件
 * - 定位签到的位置：不插临时消息，转圈提交，失败可重新发送
 * - 取消发送：文件中止上传（分片的同时通知服务端清理，原生上传的通知原生取消），文本、语音中止请求
 * - 成功：临时消息换成服务端消息，保留临时消息里已显示的图片地址（服务端地址存进 original-src，免得重新加载闪一下）；
 *   取消会话的隐藏，被回复消息的回复数加一，更新会话最后一条
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {cancelChunkedUpload, CHUNK_THRESHOLD, chunkedUpload} from '@/api/chunked-upload'
import {API_ABORTED, ApiError, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import type {CheckinPlace} from '@/checkin/map-picker'
import {$L} from '@/i18n'
import type {AppLatestPhoto} from '@/platform/app'
import {cancelUploadPhoto, uploadPhoto} from '@/platform/photo'
import {apiUrl, originUrl} from '@/platform/url'
import {socketFd} from '@/realtime/socket'
import {useSystemStore} from '@/system/settings'
import {dialog} from '@/ui/dialog'
import {useTaskDetailStore} from '@/task/detail'
import {useTaskStore} from '@/task/store'
import {useUserStore} from '@/user/store'
import {formatSize} from '@/utils/size'
import {checkFile, UploadError, uploadFile} from '@/utils/upload'
import type {RecordResult} from './input/recorder'
import type {SendType} from './input/send'
import {IMAGE_EXTS} from './message-file'
import {useMessageStore} from './messages'
import {useDialogStore} from './store'
import type {DialogMessage} from './types'

interface Job {
    controller: AbortController
    /** 分片上传的 upload_id（取消时通知服务端） */
    uploadId?: string
    /** 原生上传照片的 ID（取消时通知原生） */
    photoId?: string
    /** 失败后重新发送 */
    retry?: () => void
}

const LONG_TEXT = 5000
const IMAGE_THUMB_MAX = 500
const EXT_ICONS = new Set([
    'ai', 'avi', 'bmp', 'cdr', 'doc', 'eps', 'gif', 'mov', 'mp3', 'mp4', 'pdf', 'ppt', 'pr', 'psd', 'rar', 'svg', 'tif', 'txt', 'xls', 'zip',
])
const EXT_ALIAS: Record<string, string> = {docx: 'doc', xlsx: 'xls', pptx: 'ppt'}

/** 文件类型图标 */
export function fileIcon(ext: string): string {
    const name = EXT_ALIAS[ext] ?? ext
    return originUrl(`images/ext/${EXT_ICONS.has(name) ? name : 'file'}.png`)
}

function fileExt(name: string): string {
    return name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
}

export function isImageFile(file: File): boolean {
    return IMAGE_EXTS.has(fileExt(file.name))
}

/** 图片缩到 500 以内的缩略图和尺寸（临时消息显示用） */
function imageThumb(file: File): Promise<{thumb: string, width: number, height: number}> {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file)
        const image = new Image()
        image.onload = () => {
            URL.revokeObjectURL(url)
            const scale = Math.min(1, IMAGE_THUMB_MAX / image.width, IMAGE_THUMB_MAX / image.height)
            const canvas = document.createElement('canvas')
            canvas.width = Math.round(image.width * scale)
            canvas.height = Math.round(image.height * scale)
            canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
            resolve({thumb: canvas.toDataURL('image/webp', 0.92), width: canvas.width, height: canvas.height})
        }
        image.onerror = () => {
            URL.revokeObjectURL(url)
            reject(new Error('image'))
        }
        image.src = url
    })
}

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(reader.error ?? new Error('read'))
        reader.readAsDataURL(blob)
    })
}

const IMG_RE = /<img\s([^>]*?)src=(["'])([^"']+)\2([^>]*)>/g

/** 服务端返回的富文本沿用临时消息里的图片地址，服务端地址存进 original-src */
function keepImageSrc(html: string, temp: string): string {
    const temps = [...temp.matchAll(IMG_RE)].map(match => match[3]!)
    const count = [...html.matchAll(IMG_RE)].length
    if (count === 0 || count !== temps.length) {
        return html
    }
    let index = 0
    return html.replace(IMG_RE, (match, before: string, quote: string, src: string, after: string) => {
        const original = /original-src=/.test(match) ? '' : ` original-src=${quote}${src}${quote}`
        return `<img ${before}src=${quote}${temps[index++] ?? src}${quote}${original}${after}>`
    })
}

function failureText(error: unknown): string {
    if (error instanceof ApiError || error instanceof Error) {
        return error.message
    }
    return String(error)
}

export interface TextPayload {
    dialogId: number
    /** 网页编辑器 HTML；md 时为 Markdown 原文 */
    text: string
    md: boolean
    silence: boolean
    replyId?: number
    /** 编辑的消息 */
    updateId?: number
}

const escapeRe = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 提交文本（新发或编辑，网页输入框与 App 原生会话页共用）：编辑时图片地址换回 {{RemoteURL}} */
export async function postText({dialogId, text, md, silence, replyId = 0, updateId = 0}: TextPayload, options?: Parameters<typeof post>[2]): Promise<DialogMessage> {
    const body = updateId && !md ? text.replace(new RegExp(`src=(["'])${escapeRe(apiUrl('../'))}`, 'g'), 'src=$1{{RemoteURL}}') : text
    const {data} = await post<DialogMessage>('dialog/msg/sendtext', {
        dialog_id: dialogId,
        text: body,
        text_type: md ? 'md' : 'text',
        silence: silence ? 'yes' : 'no',
        ...(updateId ? {update_id: updateId} : {reply_id: replyId}),
    }, options)
    return data
}

/** 提交定位签到的位置 */
export async function postLocation(dialogId: number, type: string, place: CheckinPlace, spinner = false): Promise<DialogMessage> {
    const {data} = await post<DialogMessage>('dialog/msg/sendlocation', {
        dialog_id: dialogId,
        type,
        lng: place.point.lng,
        lat: place.point.lat,
        title: place.title,
        distance: place.distance,
        address: place.address || '',
        thumb: place.thumb,
    }, {spinner})
    return data
}

/** 发出（或编辑）成功的消息存进本地：取消会话隐藏；新发的再加被回复消息的回复数、更新会话最后一条和任务消息数，任务群里的文件刷新任务附件 */
export function saveSent(message: DialogMessage, update: boolean) {
    const messages = useMessageStore()
    const dialogs = useDialogStore()
    dialogs.save({id: message.dialog_id, hide: 0})
    messages.save(message)
    if (update) {
        return
    }
    const replied = message.reply_id ? messages.find(message.reply_id) : undefined
    if (replied) {
        messages.save({...replied, reply_num: (replied.reply_num ?? 0) + 1})
    }
    dialogs.updateLastMsg(message)
    useTaskStore().increaseMsgNum(message.dialog_id)
    // 任务群里发的文件同时是任务附件
    const taskId = Number(message['task_id']) || 0
    if (taskId > 0) {
        useTaskDetailStore().loadFiles(taskId).catch(error => console.warn('[sending]', error))
    }
}

export const useSendingStore = defineStore('dialogSending', () => {
    const temps = ref<DialogMessage[]>([])
    const jobs = new Map<number, Job>()
    let nextId = Math.floor(1e9 + Math.random() * 8e9)

    function insert(data: Partial<DialogMessage> & Pick<DialogMessage, 'dialog_id'>): DialogMessage {
        const temp: DialogMessage = {...data, id: nextId++, userid: useUserStore().userId}
        temps.value.push(temp)
        return temps.value.at(-1)!
    }

    function find(id: number): DialogMessage | undefined {
        return temps.value.find(item => item.id === id)
    }

    function remove(id: number) {
        temps.value = temps.value.filter(item => item.id !== id)
        jobs.delete(id)
    }

    /** 某会话（或某条消息的回复列表）里的临时消息 */
    function list(dialogId: number, msgId = 0): DialogMessage[] {
        return temps.value.filter(item => item.dialog_id === dialogId && (!msgId || item.reply_id === msgId))
    }

    function fail(temp: DialogMessage, error: unknown, retry: () => void) {
        if (error instanceof ApiError && error.ret === API_ABORTED) {
            return
        }
        temp.error = true
        temp.error_text = failureText(error)
        const job = jobs.get(temp.id)
        if (job) {
            job.retry = retry
        }
    }

    /** 提交成功：换成服务端消息并更新会话 */
    function succeed(data: DialogMessage | DialogMessage[], tempId: number) {
        const tempText = String(find(tempId)?.msg?.text ?? '')
        for (const item of Array.isArray(data) ? data : [data]) {
            if (item.type === 'text' && typeof item.msg?.text === 'string') {
                item.msg = {...item.msg, text: keepImageSrc(item.msg.text, tempText)}
            }
            saveSent(item, false)
        }
        remove(tempId)
    }

    /** 发文本；reply 为回复的消息 */
    function sendText(dialogId: number, text: string, type: SendType, reply?: DialogMessage) {
        const textType = type === 'md' ? 'md' : 'text'
        const loading = text.replace(/<img[^>]*?>/g, '').length > LONG_TEXT
        const temp = insert({
            dialog_id: dialogId,
            reply_id: reply?.id ?? 0,
            type: loading ? 'loading' : 'text',
            msg: {type: textType, text: loading ? '' : text, reply_data: reply},
        })
        const controller = new AbortController()
        jobs.set(temp.id, {controller})
        postText({dialogId, text, md: textType === 'md', silence: type === 'silence', replyId: temp.reply_id}, {signal: controller.signal}).then(data => {
            succeed(data, temp.id)
        }, error => {
            fail(temp, error, () => sendText(dialogId, text, type, reply))
        })
    }

    /** 编辑自己的文本消息，成功后 resolve */
    async function editText(dialogId: number, updateId: number, text: string, type: SendType): Promise<void> {
        try {
            saveSent(await postText({dialogId, text, md: type === 'md', silence: type === 'silence', updateId}, {spinner: 600}), true)
        } catch (error) {
            alertApiError(error)
            throw error
        }
    }

    async function sendRecord(dialogId: number, record: RecordResult, reply?: DialogMessage): Promise<void> {
        const base64 = await blobToDataUrl(record.blob)
        const temp = insert({
            dialog_id: dialogId,
            reply_id: reply?.id ?? 0,
            type: 'record',
            msg: {path: base64, duration: record.duration, reply_data: reply},
        })
        const controller = new AbortController()
        jobs.set(temp.id, {controller})
        post<DialogMessage>('dialog/msg/sendrecord', {
            dialog_id: dialogId,
            reply_id: temp.reply_id,
            base64,
            duration: record.duration,
        }, {signal: controller.signal}).then(({data}) => {
            succeed(data, temp.id)
        }, error => {
            fail(temp, error, () => void sendRecord(dialogId, record, reply))
        })
    }

    async function sendFile(dialogId: number, file: File, reply?: DialogMessage): Promise<void> {
        const maxSize = useSystemStore().uploadLimit
        if (checkFile(file, {maxSize}) === 'size') {
            void dialog.warning({
                title: $L('超出文件大小限制'),
                content: $L('文件 (*) 太大，不能发送超过(*)', file.name, formatSize(maxSize * 1024)),
            })
            return
        }
        const ext = fileExt(file.name)
        const meta: Record<string, unknown> = {type: 'file', name: file.name, size: file.size, ext, thumb: fileIcon(ext), width: 0, height: 0}
        if (isImageFile(file)) {
            Object.assign(meta, await imageThumb(file).then(data => ({type: 'img', ...data}), () => ({})))
        }
        const temp = insert({
            dialog_id: dialogId,
            reply_id: reply?.id ?? 0,
            type: 'file',
            msg: {...meta, percentage: 0.01, reply_data: reply},
        })
        const controller = new AbortController()
        const job: Job = {controller}
        jobs.set(temp.id, job)
        const onProgress = (percent: number) => {
            temp.msg = {...temp.msg, percentage: Math.max(percent, 0.01)}
        }
        const user = useUserStore()
        const headers = {token: user.token, fd: socketFd()}
        try {
            let data: unknown
            if (file.size >= CHUNK_THRESHOLD) {
                data = await chunkedUpload({
                    file,
                    scene: 'dialog_file',
                    sceneParams: {dialog_ids: [dialogId], reply_id: temp.reply_id},
                    headers,
                    onProgress,
                    onStart: uploadId => job.uploadId = uploadId,
                    signal: controller.signal,
                })
            } else {
                const result = await uploadFile({
                    action: apiUrl('dialog/msg/sendfile'),
                    file,
                    name: 'files',
                    data: {dialog_id: String(dialogId), reply_id: String(temp.reply_id)},
                    headers,
                    onProgress,
                    signal: controller.signal,
                }) as {ret?: number, msg?: string, data?: unknown} | undefined
                if (result?.ret !== 1) {
                    throw new UploadError(result?.msg || $L('网络异常，请稍后重试。'), 200, result)
                }
                data = result.data
            }
            succeed(data as DialogMessage | DialogMessage[], temp.id)
        } catch (error) {
            uploadFailed(temp.id, file.name, error)
        }
    }

    /** 上传失败：移除临时消息并提示（取消的不提示） */
    function uploadFailed(tempId: number, name: string, error: unknown) {
        if (!find(tempId) || (error instanceof UploadError && error.aborted)) {
            return
        }
        remove(tempId)
        const reason = error instanceof UploadError && error.status === 200 && error.message ? error.message : $L('网络异常，请稍后重试。')
        void dialog.warning({
            title: $L('发送失败'),
            content: $L('文件 (*) 发送失败，(*)', name, reason),
        })
    }

    /** 发 App 相册里最近的照片（latestPhoto 拿到的） */
    function sendPhoto(dialogId: number, photo: AppLatestPhoto, reply?: DialogMessage) {
        const {original, thumbnail} = photo
        const name = original.name || original.path.split('/').pop() || 'photo.jpg'
        const temp = insert({
            dialog_id: dialogId,
            reply_id: reply?.id ?? 0,
            type: 'file',
            msg: {type: 'img', name, ext: fileExt(name), thumb: thumbnail.base64, width: original.width, height: original.height ?? 0, reply_data: reply},
        })
        const job: Job = {controller: new AbortController()}
        jobs.set(temp.id, job)
        uploadPhoto({
            url: apiUrl('dialog/msg/sendfile'),
            data: {dialog_id: dialogId, reply_id: temp.reply_id, filename: name},
            headers: {token: useUserStore().token, fd: socketFd()},
            path: original.path,
            fieldName: 'files',
        }, id => job.photoId = id).then(data => {
            if (find(temp.id)) {
                succeed(data as DialogMessage | DialogMessage[], temp.id)
            }
        }, error => uploadFailed(temp.id, name, error))
    }

    /** 发定位签到选的位置 */
    function sendLocation(dialogId: number, type: string, place: CheckinPlace) {
        postLocation(dialogId, type, place, true).then(data => saveSent(data, false), error => {
            void dialog.confirm({
                type: 'error',
                title: $L('发送失败'),
                content: failureText(error),
                okText: $L('重新发送'),
                cancelText: $L('取消发送'),
                onOk: () => sendLocation(dialogId, type, place),
            })
        })
    }

    /** 取消还没发出去的消息，返回是否取消到了 */
    function cancel(id: number): boolean {
        if (!find(id)) {
            return false
        }
        const job = jobs.get(id)
        job?.controller.abort()
        if (job?.uploadId) {
            cancelChunkedUpload(job.uploadId)
        }
        if (job?.photoId) {
            cancelUploadPhoto(job.photoId)
        }
        remove(id)
        return true
    }

    /** 点失败图标：重新发送或取消发送 */
    function showFailure(id: number) {
        const temp = find(id)
        const retry = jobs.get(id)?.retry
        if (!temp?.error || !retry) {
            return
        }
        void dialog.confirm({
            type: 'error',
            title: $L('发送失败'),
            content: String(temp.error_text ?? ''),
            okText: $L('重新发送'),
            cancelText: $L('取消发送'),
            onOk: () => {
                remove(id)
                retry()
            },
            onCancel: () => remove(id),
        })
    }

    return {temps, list, sendText, editText, sendRecord, sendFile, sendPhoto, sendLocation, cancel, showFailure}
})
