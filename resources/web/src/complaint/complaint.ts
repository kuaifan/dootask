/**
 * 举报：类型（会话里举报投诉、举报管理共用）、举报图解析
 */
import {$L} from '@/i18n'
import type {MediaItem} from '@/shell/commands'
import {apiUrl} from '@/platform/url'

export interface ComplaintType {
    id: number
    label: string
}

export const complaintTypes = (): ComplaintType[] => [
    {id: 10, label: $L('诈骗诱导转账')},
    {id: 20, label: $L('引流下载其他APP付费')},
    {id: 30, label: $L('敲诈勒索')},
    {id: 40, label: $L('照片与本人不一致')},
    {id: 50, label: $L('色情低俗')},
    {id: 60, label: $L('频繁广告骚扰')},
    {id: 70, label: $L('其他问题')},
]

export interface Complaint {
    id: number
    type: number
    reason: string
    /** 后端存的 JSON 字符串（路径数组） */
    imgs: string | string[] | null
    status: number
    userid: number
    created_at: string
}

/** 举报图：路径数组（JSON 字符串或数组）→ 查看器列表 */
export function complaintImages(imgs: Complaint['imgs']): MediaItem[] {
    let paths: unknown = imgs
    if (typeof imgs === 'string') {
        try {
            paths = JSON.parse(imgs)
        } catch {
            paths = []
        }
    }
    return Array.isArray(paths)
        ? paths.filter((path): path is string => typeof path === 'string' && path !== '').map(path => ({src: apiUrl(`../${path}`), width: 0, height: 0}))
        : []
}
