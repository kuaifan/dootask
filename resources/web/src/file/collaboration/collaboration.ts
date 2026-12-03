/**
 * 协作文件（会话、项目群聊、任务里发过的文件）：筛选条件、接口数据与显示规则、首页缓存校验
 */
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import {dayjs, type Dayjs} from '@/utils/dayjs'

export type CollabScope = 'all' | 'conversation' | 'project'
export type ConversationType = 'all' | 'private' | 'group'
export type ProjectSource = 'all' | 'project_chat' | 'task'
export type CollabFileType = 'all' | 'document' | 'sheet' | 'slide' | 'image' | 'video' | 'archive' | 'other'
export type SenderScope = 'all' | 'mine'
export type CollabViewMode = 'grid' | 'list'

export interface CollabFilters {
    scope: CollabScope
    conversationType: ConversationType
    projectId: number
    projectSource: ProjectSource
    fileType: CollabFileType
    senderScope: SenderScope
}

export interface CollabFile {
    /** 附件索引 ID；文件消息为 0 */
    attachment_id: number
    attachment_source: 'file_message' | 'inline_image'
    /** 在消息里的位置（内嵌图片的序号，从 0 开始） */
    attachment_position: number
    /** 名称是后端生成的（内嵌图片没有名称） */
    generated_name: boolean
    msg_id: number
    dialog_id: number
    name: string
    ext: string
    size: number
    /** 图片缩略图，不是图片时为空 */
    image_url: string
    width: number
    height: number
    file_type: Exclude<CollabFileType, 'all'>
    source_type: 'private' | 'group' | 'project_chat' | 'task'
    source_name: string
    project_id: number
    project_name: string
    task_id: number
    task_name: string
    sender: {userid: number, nickname?: string}
    created_at: string
}

export interface CollabPage {
    list: CollabFile[]
    /** 不透明游标，没有下一页时为 0 */
    next_cursor: string | number
    has_more: boolean
}

export interface CollabCache extends CollabPage {
    version: number
    userId: number
    params: CollabFilters
}

export const DEFAULT_FILTERS: CollabFilters = {
    scope: 'all',
    conversationType: 'all',
    projectId: 0,
    projectSource: 'all',
    fileType: 'all',
    senderScope: 'all',
}

export const CACHE_VERSION = 1

const OPTIONS = {
    scope: ['all', 'conversation', 'project'],
    conversationType: ['all', 'private', 'group'],
    projectSource: ['all', 'project_chat', 'task'],
    fileType: ['all', 'document', 'sheet', 'slide', 'image', 'video', 'archive', 'other'],
    senderScope: ['all', 'mine'],
} as const

/** 缓存可用时返回其中的筛选条件（版本、用户、各项取值都要对得上） */
export function cachedFilters(cache: unknown, userId: number): CollabFilters | null {
    if (!cache || typeof cache !== 'object') {
        return null
    }
    const {version, userId: owner, params, list} = cache as Partial<CollabCache>
    if (version !== CACHE_VERSION || owner !== userId || !params || typeof params !== 'object' || !Array.isArray(list)) {
        return null
    }
    for (const [key, values] of Object.entries(OPTIONS)) {
        if (!(values as readonly string[]).includes(params[key as keyof typeof OPTIONS])) {
            return null
        }
    }
    return {...params, projectId: Math.max(0, Math.trunc(Number(params.projectId)) || 0)}
}

/** 接口参数（sender_id 为 0 表示不限） */
export function requestParams(filters: CollabFilters, userId: number) {
    return {
        scope: filters.scope,
        conversation_type: filters.conversationType,
        project_id: filters.projectId,
        project_source: filters.projectSource,
        file_type: filters.fileType,
        sender_id: filters.senderScope === 'mine' ? userId : 0,
    }
}

/** 同一条消息可能有多张内嵌图片，按附件区分 */
export function collabKey(item: CollabFile): string {
    return item.attachment_id ? `attachment-${item.attachment_id}` : `message-${item.msg_id}`
}

/** 类型图标（见 FileIcon） */
export function collabIcon(item: CollabFile): string {
    switch (item.file_type) {
        case 'sheet':
            return 'excel'
        case 'slide':
            return 'ppt'
        case 'document':
            return item.ext === 'pdf' ? 'pdf' : 'word'
        case 'image':
            return 'picture'
        case 'video':
            return 'media'
        case 'archive':
            return 'archive'
        default:
            return 'file'
    }
}

export function collabName(item: CollabFile): string {
    if (item.attachment_source === 'inline_image' && item.generated_name) {
        return $L('聊天图片 (*)', `${dayjs(item.created_at).format('YYYY-MM-DD HH:mm')} #${item.attachment_position + 1}`)
    }
    return item.name
}

export function collabTypeText(item: CollabFile): string {
    const labels: Record<CollabFile['file_type'], string> = {
        document: $L('文档'),
        sheet: $L('表格'),
        slide: $L('演示文稿'),
        image: $L('图片'),
        video: $L('视频'),
        archive: $L('压缩包'),
        other: $L('其他'),
    }
    return `${labels[item.file_type] ?? labels.other} · ${item.ext.toUpperCase()}`
}

export function sourceTypeText(item: CollabFile): string {
    switch (item.source_type) {
        case 'private':
            return $L('私聊')
        case 'project_chat':
            return $L('项目群聊')
        case 'task':
            return $L('任务')
        default:
            return $L('群聊')
    }
}

/** 来源的完整路径（悬停提示） */
export function sourcePath(item: CollabFile): string {
    switch (item.source_type) {
        case 'task':
            return `${item.project_name} / ${item.task_name}`
        case 'project_chat':
            return item.project_name
        case 'private':
            return $L('个人会话')
        default:
            return $L('普通群聊')
    }
}

/** 今天只显示时分，昨天"昨天 HH:mm"，其余完整日期时间 */
export function collabTime(date: string, now: Dayjs = serverNow()): string {
    const time = dayjs(date)
    if (!date || !time.isValid()) {
        return '-'
    }
    if (time.isSame(now, 'day')) {
        return time.format('HH:mm')
    }
    if (time.isSame(now.subtract(1, 'day'), 'day')) {
        return $L('昨天 (*)', time.format('HH:mm'))
    }
    return time.format('YYYY-MM-DD HH:mm')
}

/** 下载地址（相对 api/）：文件消息走消息下载，内嵌图片走附件下载 */
export function collabDownloadPath(item: CollabFile): string {
    if (item.attachment_source === 'inline_image' && item.attachment_id) {
        return `file/collaboration/download?attachment_id=${item.attachment_id}`
    }
    return `dialog/msg/download?msg_id=${item.msg_id}`
}

export interface CollabSummary {
    icon: 'all' | 'conversation' | 'project'
    title: string
    subtitle: string
}

/** 概要行；projectName 为选中的项目名（全部项目时为空） */
export function collabSummary(filters: CollabFilters, projectName: string): CollabSummary {
    if (filters.scope === 'project') {
        const name = projectName || $L('全部项目')
        const title = filters.projectSource === 'task'
            ? $L('(*) · 任务文件', name)
            : filters.projectSource === 'project_chat' ? $L('(*) · 项目群聊文件', name) : $L('(*) · 全部文件', name)
        return {icon: 'project', title, subtitle: $L('汇总项目群聊和项目下任务中的文件')}
    }
    if (filters.scope === 'conversation') {
        const title = filters.conversationType === 'private'
            ? $L('个人聊天文件')
            : filters.conversationType === 'group' ? $L('普通群聊文件') : $L('全部会话文件')
        return {icon: 'conversation', title, subtitle: $L('来自私聊和普通群聊的文件')}
    }
    return {icon: 'all', title: $L('全部协作文件'), subtitle: $L('包含会话、项目群聊和任务中的文件')}
}
