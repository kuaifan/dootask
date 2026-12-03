/**
 * 文件独立页（/single/file/*）共用：路由参数解析、页面标题
 */
import {routeId} from '@/app/single'
import type {FileContentData} from '../content/content'

/** 消息文件、任务文件的详情（dialog/msg/detail、project/task/filedetail） */
export interface AttachmentDetail {
    file_mode?: 'md' | 'text' | 'drawio' | 'mind' | 'code' | 'office' | 'preview' | string
    content?: FileContentData
}

/** /single/file/:codeOrFileId：数字是文件 id，否则是分享码 */
export function fileSource(value: unknown): {id: number, code: string} {
    const id = routeId(value)
    return {id, code: id > 0 || typeof value !== 'string' ? '' : value}
}

/** 文件页标题：看历史版本时用传进来的标题，否则"名称 [创建时间]" */
export function singleFileTitle(file: {name: string, created_at?: string} | null, historyTitle: unknown): string {
    if (typeof historyTitle === 'string' && historyTitle) {
        return historyTitle
    }
    return file ? `${file.name} [${file.created_at ?? ''}]` : ''
}

/** 长文本消息转存的文件（LongText-*.txt），按文本消息格式显示 */
export function isLongTextName(name: string): boolean {
    return name.startsWith('LongText-')
}
