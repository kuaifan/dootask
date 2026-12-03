/**
 * 文件上传任务（列表面板见 FileUploadPanel，面板的显示见 panel.ts）
 * - 单个文件大小上限取系统设置；≥ 10MB 走分片（场景 file_cabinet），其余走 file/content/upload
 * - 当前文件夹已有同名文件时先确认：替换（覆盖上传）、保留两者（普通上传）或取消
 * - 上传文件夹时带上相对路径（服务端按它建目录），并发 2 个，不做同名确认
 * - 成功后写入文件缓存（含服务端顺带建的文件夹）；服务端返回失败时弹窗并在列表里显示原因，网络异常只在列表里显示
 * - 开始上传时切到上传列表面板
 */
import {defineStore} from 'pinia'
import {computed, reactive, ref} from 'vue'
import {cancelChunkedUpload, CHUNK_THRESHOLD, chunkedUpload} from '@/api/chunked-upload'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {socketFd} from '@/realtime/socket'
import {useSystemStore} from '@/system/settings'
import {dialog} from '@/ui/dialog'
import {useUserStore} from '@/user/store'
import {formatSize} from '@/utils/size'
import {checkFile, createLimiter, UploadError, uploadFile} from '@/utils/upload'
import {filePanel} from './panel'
import {useFileStore, type FileItem} from './store'

const DIRECTORY_CONCURRENCY = 2

/** 上传接口返回的文件：上传的那一项带 full_name（overwrite 为覆盖了同名文件），其余是顺带建的文件夹 */
export interface UploadedFile extends FileItem {
    full_name?: string
    overwrite?: number | boolean
}

export interface UploadTask {
    uid: number
    /** 文件名（上传文件夹时为相对路径） */
    name: string
    /** 0–100 */
    percent: number
    status: 'uploading' | 'finished' | 'error'
    /** 失败原因 */
    error: string
    /** 上传成功的文件 */
    file: UploadedFile | null
}

export interface UploadTarget {
    pid: number
    /** 选的是文件夹 */
    directory?: boolean
    /** 当前文件夹里是否已有这个名称的文件 */
    exists?: (name: string) => boolean
}

/** 进行中（含排队）的上传，移除时用来中止 */
interface Job {
    controller: AbortController
    /** 分片上传的会话 */
    uploadId?: string
}

/** 同名确认：替换为 true，保留两者为 false，取消为 null */
function askOverwrite(name: string): Promise<boolean | null> {
    return new Promise(resolve => {
        void dialog.confirm({
            okType: 'danger',
            title: $L('文件已存在'),
            content: $L('文件(*)已存在，是否替换？', name),
            okText: $L('替换'),
            extraText: $L('保留两者'),
            onExtra: () => resolve(false),
        }).then(ok => resolve(ok || null))
    })
}

async function request(file: File, pid: number, overwrite: boolean, job: Job, onProgress: (percent: number) => void): Promise<UploadedFile[]> {
    const headers = {token: useUserStore().token, fd: socketFd()}
    const signal = job.controller.signal
    if (file.size >= CHUNK_THRESHOLD) {
        const data = await chunkedUpload({
            file,
            scene: 'file_cabinet',
            sceneParams: {pid, webkit_relative_path: file.webkitRelativePath || file.name, overwrite},
            headers,
            onProgress,
            onStart: uploadId => job.uploadId = uploadId,
            signal,
        }) as UploadedFile[] | {addItem?: UploadedFile[]}
        // 秒传返回 {done, addItem}，合并返回 addItem
        return Array.isArray(data) ? data : data.addItem ?? []
    }
    const result = await uploadFile({
        action: apiUrl('file/content/upload'),
        file,
        name: 'files',
        data: {pid: String(pid), cover: overwrite ? '1' : '0', ...file.webkitRelativePath && {webkitRelativePath: file.webkitRelativePath}},
        headers,
        onProgress,
        signal,
    }) as {ret?: number, msg?: string, data?: UploadedFile[]} | undefined
    if (result?.ret !== 1) {
        throw new UploadError(result?.msg || $L('网络异常，请稍后重试。'), 200, result)
    }
    return result.data ?? []
}

export const useUploadStore = defineStore('file-upload', () => {
    const tasks = ref<UploadTask[]>([])
    const jobs = new Map<number, Job>()
    const directoryLimit = createLimiter(DIRECTORY_CONCURRENCY)
    let uid = 0

    const uploading = computed(() => tasks.value.some(task => task.status === 'uploading'))

    /** 逐个检查并上传；同名确认按顺序一个个问 */
    async function upload(files: File[], {pid, directory = false, exists}: UploadTarget) {
        const maxSize = useSystemStore().uploadLimit
        for (const file of files) {
            if (checkFile(file, {maxSize}) === 'size') {
                void dialog.warning({
                    title: $L('超出文件大小限制'),
                    content: $L('文件 (*) 太大，不能超过：(*)', file.name, formatSize(maxSize * 1024)),
                })
                continue
            }
            const overwrite = !directory && exists?.(file.name) ? await askOverwrite(file.name) : false
            if (overwrite === null) {
                continue
            }
            const task = start(file)
            void (directory ? directoryLimit(() => send(task, file, pid, overwrite)) : send(task, file, pid, overwrite))
        }
    }

    function start(file: File): UploadTask {
        const task = reactive<UploadTask>({
            uid: ++uid,
            name: file.webkitRelativePath || file.name,
            percent: 0,
            status: 'uploading',
            error: '',
            file: null,
        })
        jobs.set(task.uid, {controller: new AbortController()})
        tasks.value.push(task)
        filePanel.value = 'upload'
        return task
    }

    async function send(task: UploadTask, file: File, pid: number, overwrite: boolean) {
        const job = jobs.get(task.uid)
        // 排队时已被移除
        if (!job) {
            return
        }
        try {
            const items = await request(file, pid, overwrite, job, percent => task.percent = percent)
            useFileStore().save(items)
            task.file = items.find(item => item.full_name) ?? items.at(-1) ?? null
            task.percent = 100
            task.status = 'finished'
        } catch (error) {
            if (error instanceof UploadError && error.aborted) {
                return
            }
            task.status = 'error'
            if (error instanceof UploadError && error.status === 200) {
                task.error = error.message
                void dialog.warning({title: $L('上传失败'), content: $L('文件 (*) 上传失败，(*)', file.name, error.message)})
            } else {
                task.error = $L('网络异常，请稍后重试。')
            }
        } finally {
            jobs.delete(task.uid)
        }
    }

    /** 移除一条：上传中（含排队）的先中止，分片的同时通知服务端清理 */
    function remove(task: UploadTask) {
        const job = jobs.get(task.uid)
        if (job) {
            jobs.delete(task.uid)
            job.controller.abort()
            if (job.uploadId) {
                cancelChunkedUpload(job.uploadId)
            }
        }
        tasks.value = tasks.value.filter(item => item.uid !== task.uid)
    }

    /** 清掉已结束的（成功和失败） */
    function clearFinished() {
        tasks.value = tasks.value.filter(task => task.status === 'uploading')
    }

    return {tasks, uploading, upload, remove, clearFinished}
})
