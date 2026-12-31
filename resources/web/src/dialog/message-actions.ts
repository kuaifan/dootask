/**
 * 消息操作（菜单里的动作，界面见 views/MessageMenu.vue）
 * - 能不能做：编辑（自己的文本）、转文字（还没文字的语音）、翻译（有文字的文本、语音）；转发规则同多选（message-rows.ts isSelectable）
 * - 撤回：确认后提交；文本消息请求前先记下撤回占位（原消息还在时被压着不显示，消息一删占位原地顶上，不闪），
 *   失败且消息还在时去掉占位
 * - 转文字、表情回应：同一条消息处理中不重复提交（message-busy.ts）；表情回应记进最近用过
 * - 复制文字：取气泡里渲染出的文字，非 md 合并空行、去首尾空白
 * - 图片：客户端里复制图片（画到 canvas 转 base64 交给壳）、下载图片（客户端弹保存框，其余直接下载）
 * - 标注：dialog/msg/tag 切换；标注、待办等操作的结果都是"原消息更新 + 可能新增的系统消息"（message-change.ts）
 */
import {get} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {downloadUrl} from '@/app/open'
import {canWriteClipboardImage, writeClipboardImage} from '@/platform/clipboard'
import {isElectron} from '@/platform/env'
import {electronSend} from '@/platform/electron'
import {apiUrl} from '@/platform/url'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {textToParagraphs} from '@/utils/html'
import {useDraftStore} from './drafts'
import {MESSAGE_SPINNER_DELAY, withMessageBusy} from './message-busy'
import {applyMessageChange, type MessageChange} from './message-change'
import {useMessageStore} from './messages'
import {rememberEmoji} from './recent-emojis'
import type {DialogMessage} from './types'

function messageText(message: DialogMessage): string {
    return typeof message.msg?.text === 'string' ? message.msg.text : ''
}

export function isMarkdown(message: DialogMessage): boolean {
    return message.msg?.type === 'md'
}

export function canEdit(message: DialogMessage, userId: number): boolean {
    return message.userid === userId && message.type === 'text'
}

export function canVoice2Text(message: DialogMessage): boolean {
    return message.type === 'record' && !messageText(message)
}

export function canTranslate(message: DialogMessage): boolean {
    return (message.type === 'text' || message.type === 'record') && !!messageText(message)
}

/** 有可复制的文字（文本消息去掉标签后不为空） */
export function hasCopyText(message: DialogMessage): boolean {
    return message.type === 'text' && messageText(message).replace(/<[^>]+>/g, '').length > 0
}

/** 放回输入框编辑的 HTML：md 按纯文字分段，其余换回服务器地址（提及、图片宽高由输入框解析时处理） */
export function editorContent(message: DialogMessage): string {
    const text = messageText(message)
    return isMarkdown(message) ? textToParagraphs(text) : text.replaceAll('{{RemoteURL}}', apiUrl('../'))
}

/** 整理复制出的消息文字：统一换行符；非 Markdown 把段落/列表产生的双空行压成单换行，Markdown 压掉多余连续空行 */
export function normalizeCopiedText(text: string, markdown: boolean): string {
    const normalized = text.replace(/\r\n?/g, '\n')
    return (markdown ? normalized.replace(/\n{3,}/g, '\n\n') : normalized.replace(/\n\n/g, '\n')).trim()
}

/** 提取气泡里的可读文字：含 Markdown 代码块头部操作栏时克隆并移除，避免带出语言名与「复制」按钮文字 */
function extractRenderedText(content: HTMLElement): string {
    if (!content.querySelector('.code-block-header')) {
        return content.innerText ?? content.textContent ?? ''
    }
    const clone = content.cloneNode(true) as HTMLElement
    clone.querySelectorAll('.code-block-header').forEach(node => node.remove())
    const host = content.parentElement ?? document.body
    if (!host) {
        return clone.innerText ?? clone.textContent ?? ''
    }
    clone.setAttribute('aria-hidden', 'true')
    clone.style.position = 'fixed'
    clone.style.left = '-99999px'
    clone.style.top = '0'
    clone.style.opacity = '0'
    clone.style.pointerEvents = 'none'
    host.appendChild(clone)
    try {
        return clone.innerText ?? clone.textContent ?? ''
    } finally {
        clone.remove()
    }
}

/** 气泡里显示的文字；没有内容元素时为 null */
export function renderedText(content: HTMLElement | null, message: DialogMessage): string | null {
    if (!content) {
        return null
    }
    return normalizeCopiedText(extractRenderedText(content), isMarkdown(message))
}

/** 撤回：先记下撤回的原文（重新编辑用），原消息移除时占位原地顶上 */
export async function withdraw(message: DialogMessage): Promise<void> {
    const drafts = useDraftStore()
    const messages = useMessageStore()
    const text = messageText(message)
    const preSaved = message.type === 'text' && !!text
    if (preSaved) {
        drafts.saveWithdraw({id: message.id, dialog_id: message.dialog_id, prev_id: message.prev_id, msg: {type: message.msg?.type as string | undefined, text}})
    }
    try {
        await get('dialog/msg/withdraw', {msg_id: message.id})
    } catch (error) {
        // 接口报错但服务端其实撤回了（消息已被推送删掉）时保留占位
        if (preSaved && messages.find(message.id)) {
            drafts.removeWithdraw(message.id)
        }
        throw error
    }
    messages.forget([message.id])
}

export function withdrawMessage(message: DialogMessage): void {
    void dialog.confirm({
        content: $L('确定撤回此信息吗？'),
        okText: $L('撤回'),
        okType: 'danger',
        onOk: async () => {
            await withdraw(message)
            return $L('消息已撤回')
        },
    })
}

export function voice2text(message: DialogMessage): void {
    const messages = useMessageStore()
    void withMessageBusy(message.id, async () => {
        try {
            const {data} = await get<DialogMessage>('dialog/msg/voice2text', {msg_id: message.id})
            messages.save(data)
        } catch (error) {
            toastApiError(error)
        }
    })
}

export function toggleEmoji(message: DialogMessage, symbol: string): void {
    const messages = useMessageStore()
    rememberEmoji(symbol)
    void withMessageBusy(message.id, async () => {
        try {
            const {data} = await get<DialogMessage>('dialog/msg/emoji', {msg_id: message.id, symbol})
            messages.save(data)
        } catch (error) {
            toastApiError(error)
        }
    }, MESSAGE_SPINNER_DELAY)
}

export function toggleTag(message: DialogMessage): void {
    void withMessageBusy(message.id, async () => {
        try {
            const {data} = await get<MessageChange>('dialog/msg/tag', {msg_id: message.id})
            applyMessageChange(data)
        } catch (error) {
            toastApiError(error)
        }
    }, MESSAGE_SPINNER_DELAY)
}

function loadImageCanvas(src: string): Promise<HTMLCanvasElement> {
    return new Promise((resolve, reject) => {
        const image = new Image()
        image.crossOrigin = 'anonymous'
        image.onload = () => {
            const canvas = document.createElement('canvas')
            canvas.width = image.naturalWidth
            canvas.height = image.naturalHeight
            canvas.getContext('2d')?.drawImage(image, 0, 0)
            resolve(canvas)
        }
        image.onerror = reject
        image.src = src
    })
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
    return new Promise((resolve, reject) => {
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('toBlob failed')), 'image/png')
    })
}

export function canCopyImage(): boolean {
    return isElectron || canWriteClipboardImage()
}

/** 复制图片：客户端走壳，网页端走 ClipboardItem 写 PNG */
export function copyImage(src: string): void {
    if (isElectron) {
        loadImageCanvas(src).then(canvas => {
            const format = /\.jpe?g$/i.test(src) ? 'jpeg' : /\.webp$/i.test(src) ? 'webp' : 'png'
            electronSend('copyBase64Image', {base64: canvas.toDataURL(`image/${format}`)})
        }).catch(error => console.warn('[copy-image]', error))
        return
    }
    loadImageCanvas(src)
        .then(canvasToPngBlob)
        .then(writeClipboardImage)
        .then(() => toast.success($L('复制成功')))
        .catch(error => {
            console.warn('[copy-image]', error)
            toast.error($L('复制失败'))
        })
}

export function downloadImage(src: string): void {
    if (isElectron) {
        electronSend('saveImageAt', {params: {}, url: src})
    } else {
        downloadUrl(src, false)
    }
}
