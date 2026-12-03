/**
 * 关联任务（在消息 / 描述里互相提到的任务）：拉列表、解除关联（任务详情、App 原生任务页共用）
 */
import {get, post} from '@/api/client'
import type {Task} from './types'

export interface RelatedTask {
    related_task_id: number
    /** 我提到了它 */
    mention?: boolean | number
    /** 它提到了我 */
    mentioned_by?: boolean | number
    task: Pick<Task, 'name' | 'project_id' | 'flow_item_id' | 'flow_item_name' | 'flow_item_status' | 'flow_item_color' | 'complete_at' | 'archived_at'> & {
        project_name?: string
        column_name?: string
    }
}

export async function fetchRelatedTasks(taskId: number): Promise<RelatedTask[]> {
    const {data} = await get<{list?: RelatedTask[]}>('project/task/related', {task_id: taskId})
    return data.list ?? []
}

export async function removeRelatedTask(taskId: number, relatedId: number): Promise<void> {
    await post('project/task/related_delete', {task_id: taskId, related_task_id: relatedId})
}
