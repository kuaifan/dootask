/**
 * 项目标签（project/tag/*）：任务详情选标签、标签管理抽屉共用
 */
import {get, post, type ApiResponse} from '@/api/client'

export interface ProjectTag {
    id: number
    project_id: number
    name: string
    desc?: string | null
    color?: string | null
    /** 创建人 */
    userid?: number
    created_at?: string
}

export interface TagDraft {
    id?: number
    project_id: number
    name: string
    desc: string
    color: string
}

export async function loadProjectTags(projectId: number): Promise<ProjectTag[]> {
    const {data} = await get<ProjectTag[]>('project/tag/list', {project_id: projectId})
    return Array.isArray(data) ? data : []
}

export function saveProjectTag(tag: TagDraft): Promise<ApiResponse<ProjectTag>> {
    return post<ProjectTag>('project/tag/save', {...tag})
}

export async function deleteProjectTag(id: number): Promise<string> {
    const {msg} = await get('project/tag/delete', {id})
    return msg
}

/** 按 ID 顺序保存排序（仅项目负责人） */
export async function sortProjectTags(projectId: number, ids: number[]): Promise<string> {
    const {msg} = await post('project/tag/sort', {project_id: projectId, list: ids})
    return msg
}
