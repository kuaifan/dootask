/**
 * 文件消息：查看、下载、会话里的图片列表（点图片时组成查看器列表）
 * - 查看：mp4 用查看器播放，图片用查看器（会话里所有图片），其余在内置窗口打开文件查看页
 * - 下载：先确认（文件名 + 大小），长文本没有下载，改为查看
 */
import {openWindow, downloadUrl} from '@/app/open'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {runCommand, type MediaItem} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import {formatSize} from '@/utils/size'
import {originalImage} from '@/media/preview'
import type {DialogMessage} from './types'

export interface MessageFile {
    name: string
    size: number
    ext: string
    path: string
    thumb: string
    width: number
    height: number
    /** 上传进度（本地临时消息） */
    percentage: number
    /** img：图片消息 */
    type: string
}

export const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'webp', 'gif', 'png'])

export function messageFile(message: DialogMessage): MessageFile {
    const msg = message.msg ?? {}
    const text = (key: string) => typeof msg[key] === 'string' ? msg[key] : ''
    return {
        name: text('name'),
        size: Number(msg.size) || 0,
        ext: text('ext').toLowerCase(),
        path: text('path'),
        thumb: text('thumb'),
        width: Number(msg.width) || 0,
        height: Number(msg.height) || 0,
        percentage: Number(msg.percentage) || 0,
        type: text('type'),
    }
}

/** 富文本里的图片（original-width / height 是缩放前的尺寸） */
function textImages(html: string): MediaItem[] {
    const remote = apiUrl('../')
    return (html.match(/<img[^>]*?>/g) ?? []).flatMap(tag => {
        const src = tag.match(/src=(["'])([^'"]*)\1/)?.[2]
        if (!src) {
            return []
        }
        const width = Number(tag.match(/(?:original-)?width="(\d+)"/)?.[1]) || 0
        const height = Number(tag.match(/(?:original-)?height="(\d+)"/)?.[1]) || 0
        return [{src: src.replaceAll('{{RemoteURL}}', remote), width, height}]
    })
}

/** 会话里能浏览的图片：图片文件消息 + 文本消息里 class="browse" 的图片 */
export function dialogImages(messages: readonly DialogMessage[]): MediaItem[] {
    return messages.flatMap(message => {
        if (message.type === 'file') {
            const file = messageFile(message)
            return IMAGE_EXTS.has(file.ext) ? [{src: file.path, width: file.width, height: file.height}] : []
        }
        const text = message.type === 'text' && typeof message.msg?.text === 'string' ? message.msg.text : ''
        return /<img\s+class="browse"[^>]*?>/.test(text) ? textImages(text) : []
    })
}

/** 用查看器打开图片：列表里没有这张时放在最前 */
export function previewImage(src: string, list: MediaItem[]): void {
    const current = originalImage(src)
    const items = list.some(item => originalImage(item.src) === current) ? list : [{src, width: 0, height: 0}, ...list]
    runCommand('media.preview', {index: src, list: items})
}

/** 在内置窗口打开文件查看页（长文本为完整内容） */
function openFilePage(message: DialogMessage, file: MessageFile): void {
    openWindow(apiUrl(`../single/file/msg/${message.id}`), {
        name: `file-msg-${message.id}`,
        title: message.type === 'longtext' ? $L('消息详情') : `${file.name} (${formatSize(file.size)})`,
    })
}

export function viewMessageFile(message: DialogMessage, images: () => MediaItem[]): void {
    if (!message.created_at) {
        return
    }
    const file = messageFile(message)
    if (file.ext === 'mp4') {
        runCommand('media.preview', {index: 0, list: [{src: file.path, width: file.width, height: file.height}]})
    } else if (IMAGE_EXTS.has(file.ext)) {
        previewImage(file.path, images())
    } else {
        openFilePage(message, file)
    }
}

export function downloadMessageFile(message: DialogMessage): void {
    if (!message.created_at) {
        return
    }
    const file = messageFile(message)
    if (message.type === 'longtext') {
        openFilePage(message, file)
        return
    }
    dialog.confirm({
        title: $L('下载文件'),
        content: `${file.name} (${formatSize(file.size)})`,
        okText: $L('立即下载'),
        onOk: () => downloadUrl(apiUrl(`dialog/msg/download?msg_id=${message.id}`)),
    })
}
