/**
 * 文件内容：读取、保存、在线预览地址，以及打开方式的判断
 * - file/content 的 content：文本 {type: 'md' | 'text', content}；上传的文件按扩展名转换，能在线预览的带 {preview: true, name, key}
 *   图表、思维导图为各自的结构；Office 文件不走这里（编辑器自己按地址下载）
 * - 保存提交整段内容的 JSON
 */
import {ApiError, get, post} from '@/api/client'
import {apiUrl} from '@/platform/url'
import type {FileItem} from '../store'

const OFFICE_TYPES = ['word', 'excel', 'ppt']

export interface FileContentData {
    type?: string
    content?: string
    preview?: boolean
    name?: string
    key?: string
    [key: string]: unknown
}

declare module '@/realtime/socket' {
    interface SocketMessages {
        /** 正在看某个页面的成员（文件页里打开的文件按 /single/file/:id 上报，见 app/realtime.ts） */
        path: {data: {path: string, userids: number[]}}
    }
}

export function isOffice(type: string): boolean {
    return OFFICE_TYPES.includes(type)
}

/** 用只读预览：只读权限，或竖屏下"文本"以外的类型（图表、导图等在手机上不好编辑） */
export function previewOnly(file: Pick<FileItem, 'type' | 'permission'>, portrait: boolean): boolean {
    return file.permission === 0 || (portrait && file.type !== 'document')
}

/** 版本号与内容一起读取。旧缓存缺少版本号时按 0 处理，只允许写入尚无历史的文件。 */
export async function fetchContent(id: number | string, historyId = 0) {
    const {data} = await get<{content: FileContentData, version_id?: number}>('file/content', historyId > 0 ? {id, history_id: historyId} : {id})
    return {content: data.content ?? {}, versionId: data.version_id ?? 0}
}

export async function saveContent(id: number, content: string, baseVersionId: number) {
    const {data, msg} = await post<{id: number, size: number}>('file/content/save', {id, content, base_version_id: baseVersionId})
    return {size: data.size, versionId: data.id, msg}
}

export function isVersionConflict(error: unknown): error is ApiError {
    return error instanceof ApiError && error.data?.code === 'version_conflict'
}

export interface AiFilePatchResult {
    file_id: number
    dry_run: boolean
    prev_version_id: number
    version_id: number
    size: number
    applied_ops?: number
    summary?: string
}

export interface AiFileRollbackResult {
    file_id: number
    prev_version_id: number
    version_id: number
    restored_from_id: number
    size: number
    summary?: string
}

export async function patchAiFile(params: {
    id: number
    base_version_id: number
    operations: Record<string, unknown>[]
    dry_run?: boolean
    summary?: string
}): Promise<{data: AiFilePatchResult, msg: string}> {
    const {data, msg} = await post<AiFilePatchResult>('file/ai/patch', params)
    return {data, msg}
}

export async function rollbackAiFile(id: number, targetVersionId: number, summary = ''): Promise<{data: AiFileRollbackResult, msg: string}> {
    const {data, msg} = await post<AiFileRollbackResult>('file/ai/rollback', {
        id,
        target_version_id: targetVersionId,
        ...summary ? {summary} : {},
    })
    return {data, msg}
}

/** 在线预览页（服务端转换后的预览，带版本号和时间戳避免缓存）；key 服务端已编码好，原样拼上 */
export function previewUrl({name = '', key = ''}: FileContentData, now = Date.now()): string {
    const query = new URLSearchParams({version: window.systemInfo.version, __: String(now)})
    return apiUrl(`../online/preview/${encodeURIComponent(name)}?key=${key}&${query}`)
}
