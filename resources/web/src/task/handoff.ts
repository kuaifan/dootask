/**
 * 任务流转记录与指派负责人（projecttaskhandoff/*，任务详情、App 原生任务页共用）
 * - 负责人视角开启时带生效的部门范围，否则为 all
 * - 记录的来源、负责人 / 状态变化的判断与文字
 */
import {get, post} from '@/api/client'
import {$L} from '@/i18n'
import {useOwnerViewStore} from '@/project/owner-view'
import type {SearchUser} from '@/user/select/items'
import {useTaskStore} from './store'
import type {Task} from './types'

export interface HandoffState {
    owners: number[]
    flow_item_name?: string | null
    complete_at?: string | null
    archived_at?: string | null
}

export interface HandoffRecord {
    id: number
    userid: number
    source: string
    created_at: string
    record: {before?: HandoffState | null, after: HandoffState, note?: string}
}

export interface HandoffPage {
    lists: HandoffRecord[]
    has_more: boolean
    can_assign: boolean
}

export interface AssignOptions {
    owners: number[]
    /** 管理范围外、不可移除的负责人 */
    protected: number[]
    candidates: number[]
    users: SearchUser[]
    note_required: boolean
    version: string | number
}

function params(taskId: number, extra: Record<string, unknown> = {}) {
    return {task_id: taskId, department_owner_ids: useOwnerViewStore().query() ?? 'all', ...extra}
}

/** beforeId 为已加载的最后一条，0 为第一页 */
export async function fetchHandoffs(taskId: number, beforeId: number, pagesize?: number): Promise<HandoffPage> {
    const {data} = await get<HandoffPage>('projecttaskhandoff/lists', params(taskId, {before_id: beforeId, ...pagesize ? {pagesize} : {}}))
    return data
}

export async function fetchAssignOptions(taskId: number): Promise<AssignOptions> {
    const {data} = await get<AssignOptions>('projecttaskhandoff/options', params(taskId))
    return data
}

/** 指派负责人（owners 为完整的目标负责人，含不可移除的），成功后存入最新的任务，返回服务端的提示 */
export async function assignOwners(taskId: number, owners: number[], version: string | number, note: string): Promise<string> {
    const {data, msg} = await post<Task>('projecttaskhandoff/assign', params(taskId, {owners, version, note}))
    useTaskStore().save(data)
    return msg
}

/** 可选的成员：候选人加当前负责人 */
export function assignableUsers(options: AssignOptions): SearchUser[] {
    return options.users.filter(user => options.candidates.includes(user.userid) || options.owners.includes(user.userid))
}

export function ownersChanged(item: HandoffRecord): boolean {
    return !item.record.before || JSON.stringify(item.record.before.owners) !== JSON.stringify(item.record.after.owners)
}

export function flowChanged(item: HandoffRecord): boolean {
    return !!item.record.before && item.record.before.flow_item_name !== item.record.after.flow_item_name
}

/** 状态名（存的是 "status|name|color"），没有为「无」 */
export function handoffFlowName(value: string | null | undefined): string {
    return (value ?? '').split('|')[1] || $L('无')
}

/** 完成、归档的变化（已翻译） */
export function stateChanges(item: HandoffRecord): string[] {
    const {before, after} = item.record
    if (!before) {
        return []
    }
    const list: string[] = []
    if (!!before.complete_at !== !!after.complete_at) {
        list.push(after.complete_at ? $L('标记已完成') : $L('标记未完成'))
    }
    if (!!before.archived_at !== !!after.archived_at) {
        list.push(after.archived_at ? $L('任务归档') : $L('任务取消归档'))
    }
    return list
}

const SOURCES: Record<string, string> = {
    create: '创建任务',
    copy: '复制任务',
    assign: '指派负责人',
    flow: '状态流转',
    move: '移动任务',
    transfer: '移交任务身份',
    member_exit: '退出项目',
    recurring: '重复任务',
    auto_archive: '任务自动归档',
}

/** 记录的来源（已翻译） */
export function sourceLabel(item: HandoffRecord): string {
    const source = SOURCES[item.source]
    if (source) {
        return $L(source)
    }
    return ownersChanged(item) ? $L('修改负责人') : $L('任务状态')
}
