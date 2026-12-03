/**
 * 用户资料卡用到的接口：共同群组、项目与任务
 * - 共同群组数量按用户缓存（打开同一个人的资料卡先显示上次的数，再刷新）
 */
import {reactive} from 'vue'
import {get} from '@/api/client'
import type {Dialog} from '@/dialog/types'
import {normalizeFlow} from '@/task/rules'
import type {Task} from '@/task/types'

/** Laravel 分页 */
export interface Paged<T> {
    data: T[]
    current_page: number
    next_page_url: string | null
}

export interface WorkProject {
    id: number
    name: string
    /** 1 负责人、2 管理员、其他成员 */
    owner: number
    task_num?: number
    task_complete?: number
}

export type WorkTask = Task & {
    /** 1 负责、0 协作 */
    owner: number
    project_name: string
    overdue?: boolean
}

export interface WorkCounts {
    project: number
    todo: number
    done: number
}

/** 任务标签页：待办、已完成 */
export type WorkTaskTab = 'todo' | 'done'

/** 负责筛选：全部、负责、协作 */
export type WorkOwner = 'all' | '1' | '0'

export const commonDialogCounts = reactive(new Map<number, number>())

export async function loadCommonDialogCount(userid: number): Promise<void> {
    const {data} = await get<{total: number}>('dialog/common/list', {target_userid: userid, only_count: 'yes'})
    commonDialogCounts.set(userid, data.total)
}

export async function fetchCommonDialogs(userid: number, page: number): Promise<Paged<Dialog>> {
    return (await get<Paged<Dialog>>('dialog/common/list', {target_userid: userid, page})).data
}

function ownerParam(owner: WorkOwner) {
    return owner === 'all' ? {} : {owner}
}

export async function fetchWorkCounts(userid: number, owner: WorkOwner): Promise<WorkCounts> {
    return (await get<WorkCounts>('project/user/counts', {userid, ...ownerParam(owner)})).data
}

export async function fetchWorkProjects(userid: number, page: number): Promise<Paged<WorkProject>> {
    return (await get<Paged<WorkProject>>('project/user/projects', {userid, page})).data
}

/** 工作流状态名称是 "status|name|color"，拆开后给状态标签用 */
export async function fetchWorkTasks(userid: number, tab: WorkTaskTab, owner: WorkOwner, page: number): Promise<Paged<WorkTask>> {
    const status = tab === 'todo' ? 'uncompleted' : 'completed'
    const {data} = await get<Paged<WorkTask>>('project/user/tasks', {userid, page, keys: {status}, ...ownerParam(owner)})
    return {...data, data: data.data.map(normalizeFlow)}
}
