/**
 * 任务模板管理（任务模板抽屉）：本项目的模板列表、保存、删除、设为默认、排序
 */
import {get, post, type ApiResponse} from '@/api/client'
import type {TaskTemplate} from '../templates'

export interface TemplateDraft {
    id?: number
    project_id: number
    name: string
    title: string
    content: string
    custom_fields?: Record<string, unknown> | null
}

export async function loadProjectTemplates(projectId: number): Promise<TaskTemplate[]> {
    const {data} = await get<TaskTemplate[]>('project/task/template_list', {project_id: projectId})
    return Array.isArray(data) ? data : []
}

export function saveTemplate(draft: TemplateDraft): Promise<ApiResponse<TaskTemplate>> {
    return post<TaskTemplate>('project/task/template_save', {...draft})
}

export async function deleteTemplate(id: number): Promise<string> {
    const {msg} = await get('project/task/template_delete', {id})
    return msg
}

/** 设为默认；已是默认时取消默认 */
export async function toggleDefaultTemplate(projectId: number, id: number): Promise<string> {
    const {msg} = await get('project/task/template_default', {id, project_id: projectId})
    return msg
}

export async function sortTemplates(projectId: number, ids: number[]): Promise<string> {
    const {msg} = await post('project/task/template_sort', {project_id: projectId, list: ids})
    return msg
}
