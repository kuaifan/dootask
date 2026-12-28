/**
 * 文本消息（富文本 HTML）显示前的处理
 * - 连续三个以上空行压成一个，空段落补换行，&nbsp; 换成空格
 * - {{RemoteURL}} 换成服务器地址；@我 换成高亮样式
 * - 标签外（且不在 <a> 里）的 http(s) 地址变成链接
 * - 图片按原始尺寸缩到 220px 内（表情包 150px）；本站的 png / jpg 用服务端裁剪（长宽比超过 5.5 的裁成 5:1）
 *   没有尺寸的图片包一层限制最大宽度；之前加载失败的直接用占位图（见 image-failed.ts）
 */
import {apiUrl} from '@/platform/url'
import {fitImage} from '@/media/fit-image'
import {isSafeUrl, sanitizeHtml} from '@/utils/sanitize'
import {FAILED_IMAGE_SRC, isImageFailed} from './image-failed'

const IMAGE_SIZE = 220
const EMOTICON_SIZE = 150

const LINK = /(^|[^'"])((https?:\/\/)((\w|=|\?|\.|\/|&|-|:|\+|%|;|#|@|,|!)+))/g

export function formatTextMessage(text: string, userId: number): string {
    if (!text) {
        return ''
    }
    const remote = apiUrl('../')
    let html = text.trim()
        .replace(/(\n\x20*){3,}/g, '\n\n')
        .replaceAll('&nbsp;', ' ')
        .replaceAll('<p></p>', '<p><br></p>')
        .replaceAll('{{RemoteURL}}', remote)
        .replaceAll(`<span class="mention user" data-id="${userId}">`, `<span class="mention me" data-id="${userId}">`)
    if (/https?:\/\//.test(html)) {
        html = linkify(html)
    }
    html = html.replace(/<img\s+[^>]*?>/gi, tag => sizeImage(tag, remote))
    return sanitizeHtml(html)
}

/** 标签外、且不在 <a> 里的地址变成链接 */
function linkify(html: string): string {
    let inLink = false
    return html.split(/(<[^>]*>)/g).map(part => {
        if (part.startsWith('<')) {
            if (/^<a[\s>]/i.test(part)) {
                inLink = true
            } else if (/^<\/a>/i.test(part)) {
                inLink = false
            }
            return part
        }
        return inLink ? part : part.replace(LINK, '$1<a href="$2" target="_blank" rel="noopener noreferrer">$2</a>')
    }).join('')
}

function attr(tag: string, name: string): string | null {
    return tag.match(new RegExp(`\\s+${name}=(["'])([^'"]*)\\1`, 'i'))?.[2] ?? null
}

function sizeImage(tag: string, remote: string): string {
    const src = attr(tag, 'src')
    if (!src || !isSafeUrl(src, {allowDataImage: true})) {
        return tag
    }
    const width = Number(attr(tag, 'width')) || 0
    const height = Number(attr(tag, 'height')) || 0
    if (!width || !height) {
        return `<div class="no-size-image">${tag}</div>`
    }
    const size = fitImage(src, width, height, {max: tag.includes('emoticon') ? EMOTICON_SIZE : IMAGE_SIZE, remote})
    const srcAttr = isImageFailed(size.src) ? `src="${FAILED_IMAGE_SRC}" data-failed-src="${size.src}"` : `src="${size.src}"`
    return tag
        .replace(/\s+width=/, ' original-width=')
        .replace(/\s+height=/, ' original-height=')
        .replace(/\s+src=(["'])([^'"]*)\1/i, ` style="width:${size.width}px;height:${size.height}px" ${srcAttr}`)
}
