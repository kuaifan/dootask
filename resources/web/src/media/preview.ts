/**
 * 图片 / 视频查看器的数据整理（纯函数）
 * - 打开时缩略图、服务端裁剪图一律换成原图；index 可以是序号或图片地址
 * - 列表里有 mp4 就只播这个视频（沿用旧版：视频和图片不混在一起浏览）
 * - Electron / App 交给原生查看器，最多传 50 张，以当前这张为中心前后交替取
 */
import type {MediaItem} from '@/shell/commands'

/** 交给原生查看器的最多张数 */
export const NATIVE_MAX = 50

/** 缩略图、服务端裁剪图还原成原图地址 */
export function originalImage(src: string): string {
    return src.replace(/_thumb\.(png|jpg|jpeg)$/, '').replace(/\/crop\/([^/]+)$/, '')
}

export function isVideo(src: string): boolean {
    return /\.mp4$/i.test(src)
}

/** 换成原图地址，并把 index 落到列表范围内（地址找不到时为 0） */
export function normalizePreview(index: number | string, list: readonly MediaItem[]): {index: number, list: MediaItem[]} {
    const items = list.map(item => ({...item, src: originalImage(item.src)}))
    let position: number
    if (typeof index === 'string') {
        const current = originalImage(index)
        position = items.findIndex(item => item.src === current)
    } else {
        position = index
    }
    return {index: Math.min(Math.max(position, 0), Math.max(items.length - 1, 0)), list: items}
}

/** 超过 max 张时以 position 为中心，先往前、再往后交替取，返回新的地址列表和当前位置 */
export function nativeWindow(paths: readonly string[], position: number, max = NATIVE_MAX): {paths: string[], position: number} {
    if (paths.length <= max) {
        return {paths: [...paths], position}
    }
    const front: string[] = []
    const behind: string[] = []
    for (let i = 0; front.length + behind.length < max; i++) {
        if (position - i >= 0) {
            front.unshift(paths[position - i]!)
        }
        if (front.length + behind.length < max && position + i + 1 < paths.length) {
            behind.push(paths[position + i + 1]!)
        }
    }
    return {paths: [...front, ...behind], position: front.length - 1}
}
