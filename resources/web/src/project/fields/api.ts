/**
 * 任务自定义字段接口封装
 */
import {get, post} from '@/api/client'
import type {FieldUsage, MoveFieldPreview, ProjectField, ProjectFieldDraft} from './types'

export async function fetchProjectFields(projectId: number, includeDisabled = false): Promise<ProjectField[]> {
    const {data} = await get<{lists: ProjectField[]}>('project/field/list', {
        project_id: projectId,
        include_disabled: includeDisabled ? 1 : 0,
    })
    return data.lists ?? []
}

export async function saveProjectField(draft: ProjectFieldDraft): Promise<{data: ProjectField, msg: string}> {
    return post<ProjectField>('project/field/save', {
        ...draft,
        is_required: draft.is_required ? 1 : 0,
        show_in_card: draft.show_in_card ? 1 : 0,
        show_in_table: draft.show_in_table ? 1 : 0,
    })
}

export async function sortProjectFields(projectId: number, ids: number[]): Promise<string> {
    const {msg} = await post('project/field/sort', {project_id: projectId, ids})
    return msg
}

export async function fetchFieldUsage(id: number): Promise<FieldUsage> {
    const {data} = await get<FieldUsage>('project/field/usage', {id})
    return data
}

export async function deleteProjectField(id: number): Promise<string> {
    const {msg} = await post('project/field/delete', {id})
    return msg
}

export async function toggleGlobalField(projectId: number, fieldId: number, enabled: boolean): Promise<string> {
    const {msg} = await post('project/field/toggle', {
        project_id: projectId,
        field_id: fieldId,
        enabled: enabled ? 1 : 0,
    })
    return msg
}

export async function saveTaskFieldValues(taskId: number, values: Record<number | string, unknown>): Promise<{
    data: {task_id: number, custom_fields: Record<string, unknown>}
    msg: string
}> {
    return post<{task_id: number, custom_fields: Record<string, unknown>}>('project/field/value', {
        task_id: taskId,
        values,
    })
}

export async function fetchMoveFieldPreview(taskId: number, targetProjectId: number): Promise<MoveFieldPreview> {
    const {data} = await get<MoveFieldPreview>('project/field/move_preview', {
        task_id: taskId,
        target_project_id: targetProjectId,
    })
    return data
}
