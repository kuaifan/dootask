/**
 * 任务描述 HTML 的小工具
 * - sameContent：比对是否改过（后端保存时会给图片补 original-width / original-height，比对时忽略）
 * - contentImages：描述里的图片清单，供图片预览（带原始尺寸）
 */
import type {MediaItem} from '@/shell/commands'

const ORIGINAL_SIZE = /\s+original-(?:width|height)="\d*"/g

export function sameContent(a: string, b: string): boolean {
    return (a || '').replace(ORIGINAL_SIZE, '') === (b || '').replace(ORIGINAL_SIZE, '')
}

export function contentImages(html: string): MediaItem[] {
    const doc = new DOMParser().parseFromString(html || '', 'text/html')
    return [...doc.querySelectorAll('img')].flatMap(img => {
        const src = img.getAttribute('src')
        if (!src) {
            return []
        }
        return [{
            src,
            width: Number(img.getAttribute('original-width')) || -1,
            height: Number(img.getAttribute('original-height')) || -1,
        }]
    })
}
