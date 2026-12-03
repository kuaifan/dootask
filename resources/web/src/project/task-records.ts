/**
 * 已归档 / 已删除任务抽屉共用：筛选条件、任务状态选项、列表请求、状态与标签的展示文字
 * - 任务状态筛选值：'flow-<状态 id>'、'completed'、'uncompleted'，空为全部
 * - 有工作流时分「按工作流」「按状态」两组，多个工作流时状态名前带工作流名
 */
import {get} from '@/api/client'
import type {PageData} from '@/api/paged'
import {$L} from '@/i18n'
import {flowTone} from '@/task/flow-tone'
import {parseFlowName} from '@/task/rules'
import type {Task} from '@/task/types'
import type {ProjectFlow} from './flow-filter'

export type TaskRecordKind = 'archived' | 'deleted'

export interface TaskRecordKeys {
    name: string
    status: string
    tag: string
}

export interface TaskRecord extends Task {
    deleted_at?: string | null
    deleted_userid?: number | null
    task_tag?: Array<{name: string, color?: string | null}>
}

export interface StatusOption {
    value: string
    /** 选中后显示的文字 */
    label: string
    /** 选项里显示的文字 */
    name: string
    tone?: string
}

export interface StatusGroup {
    label: string
    options: StatusOption[]
}

export function emptyRecordKeys(): TaskRecordKeys {
    return {name: '', status: '', tag: ''}
}

export function hasRecordKeys(keys: TaskRecordKeys): boolean {
    return Object.values(keys).some(value => value !== '')
}

/** 任务状态选项；没有工作流时只有一组且标题为空 */
export function statusGroups(flows: ProjectFlow[]): StatusGroup[] {
    const states: StatusOption[] = [
        {value: 'completed', label: $L('已完成'), name: $L('已完成')},
        {value: 'uncompleted', label: $L('未完成'), name: $L('未完成')},
    ]
    const flowOptions = flows.flatMap(flow => flow.project_flow_item.map(item => ({
        value: `flow-${item.id}`,
        label: flows.length > 1 ? `${flow.name} - ${item.name}` : item.name,
        name: item.name,
        tone: flowTone(item.status, item.color) || undefined,
    })))
    if (flowOptions.length === 0) {
        return [{label: '', options: states}]
    }
    return [{label: $L('按工作流'), options: flowOptions}, {label: $L('按状态'), options: states}]
}

/** 工作流状态名，没有工作流时按是否完成 */
export function recordStatusText(task: TaskRecord): string {
    const flow = parseFlowName(task.flow_item_name)
    const name = flow ? flow.name : task.flow_item_name
    if (name) {
        return name
    }
    return task.complete_at ? $L('已完成') : $L('未完成')
}

export function recordTagText(task: TaskRecord): string {
    const names = (task.task_tag ?? []).map(({name}) => name)
    return names.length > 0 ? names.join('、') : '-'
}

/** 已归档按归档时间、已删除按删除时间倒序，只取主任务 */
export async function loadTaskRecords(kind: TaskRecordKind, projectId: number, keys: TaskRecordKeys, page: number, pagesize: number): Promise<PageData<TaskRecord>> {
    const {data} = await get<PageData<TaskRecord>>('project/task/lists', {
        keys,
        project_id: projectId,
        parent_id: -1,
        [kind]: 'yes',
        sorts: {[`${kind}_at`]: 'desc'},
        page,
        pagesize,
    })
    return data
}

/** 任务所属的列表是否已被删除（还原归档前提示会一并还原列表） */
export async function columnDeleted(columnId: number): Promise<boolean> {
    const {data} = await get<{deleted_at?: string | null}>('project/column/one', {column_id: columnId, deleted: 'all'})
    return !!data?.deleted_at
}
