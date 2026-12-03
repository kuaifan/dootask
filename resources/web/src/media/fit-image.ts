/**
 * 图片的显示尺寸和地址：按原始尺寸缩到 max 以内；本站的 png / jpg 走服务端裁剪
 * 长宽比超过 ratio + 0.5 的裁成 ratio:1（消息图片、文件缩略图、审批卡片共用）
 */
import {apiUrl} from '@/platform/url'
import {originalImage} from './preview'

/** 长宽比超过 ratio 再多这么多才裁 */
const CROP_FLOAT = 0.5

export interface FitImageOptions {
    /** 最长边，默认 220 */
    max?: number
    /** 长宽比超过 ratio + 0.5 的裁成 ratio:1，默认 5 */
    ratio?: number
    /** 服务端裁剪的缩放参数，默认 320x0 */
    percentage?: string
    /** 只有超长的才走服务端裁剪（文件消息），默认本站 png / jpg 都走 */
    cropLongOnly?: boolean
    remote?: string
}

export function fitImage(src: string, width: number, height: number, {max = 220, ratio = 5, percentage = '320x0', cropLongOnly = false, remote = apiUrl('../')}: FitImageOptions = {}): {src: string, width: number, height: number} {
    const local = /\.(png|jpg|jpeg)$/.test(src) && sameHost(src, remote)
    const long = width > 0 && height > 0 && Math.max(width / height, height / width) > ratio + CROP_FLOAT
    if (local && (long || !cropLongOnly)) {
        src = `${originalImage(src)}/crop/ratio:${ratio},percentage:${percentage}`
    }
    if (local && long) {
        if (width > height) {
            width = height * ratio
        } else {
            height = width * ratio
        }
    }
    const scale = width > 0 && height > 0 ? Math.min(1, max / Math.max(width, height)) : 1
    return {src, width: Math.round(width * scale), height: Math.round(height * scale)}
}

function sameHost(src: string, remote: string): boolean {
    try {
        return new URL(src, remote).host === new URL(remote).host
    } catch {
        return false
    }
}
