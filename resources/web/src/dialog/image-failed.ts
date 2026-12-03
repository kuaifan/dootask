/**
 * 加载失败的消息图片：换成占位图并登记，消息重新渲染时直接用占位图，不再请求
 * （Safari 不缓存失败的图片，列表回收再挂载会反复请求）；点击占位图重试
 */

/** 透明 1×1 gif，占位样式由 img[data-failed-src] 提供（content.css） */
export const FAILED_IMAGE_SRC = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

const failed = new Set<string>()

function normalize(src: string): string {
    return src.replaceAll('&amp;', '&')
}

export function isImageFailed(src: string): boolean {
    return failed.size > 0 && failed.has(normalize(src))
}

/** img 的 error 事件（捕获阶段）：换成占位图 */
export function onImageError(event: Event): void {
    const target = event.target
    if (!(target instanceof HTMLImageElement) || target.dataset.failedSrc !== undefined) {
        return
    }
    const src = target.getAttribute('src')
    if (!src || src.startsWith('data:')) {
        return
    }
    failed.add(normalize(src))
    target.dataset.failedSrc = src
    target.src = FAILED_IMAGE_SRC
}

/** 点击的是占位图时重新加载，返回 true */
export function retryFailedImage(target: HTMLImageElement): boolean {
    const src = target.dataset.failedSrc
    if (src === undefined) {
        return false
    }
    failed.delete(normalize(src))
    delete target.dataset.failedSrc
    target.src = src
    return true
}
