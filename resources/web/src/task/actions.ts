/**
 * 任务的增删改（操作菜单、新建任务、详情页、看板 / 表格共用）
 * - 操作中的任务记在 busy（超过 300ms 才算，界面显示转圈）
 * - 改失败时重新拉一次任务，把界面上先改了的值还原
 * - 改时间时按 timesConfirm 的规则先让用户确认，取消返回 null
 * - 操作成功后记一次浏览历史（最近浏览）
 * - 任务对话（没有时先创建）、发送任务到会话、移动 / 复制、按动态重置状态
 */
import {reactive, ref} from 'vue'
import {post, type ApiResponse} from '@/api/client'
import {useMessageStore} from '@/dialog/messages'
import {useDialogStore} from '@/dialog/store'
import type {DialogMessage, DialogPatch} from '@/dialog/types'
import type {ProjectColumn} from '@/project/columns'
import {dialog} from '@/ui/dialog'
import {useTaskDetailStore} from './detail'
import {useTaskStore} from './store'
import {timesConfirm} from './times'
import type {Task} from './types'

/** 超过这么久才显示操作中 */
const BUSY_DELAY = 300

/** 正在操作的任务 */
export const busyTasks = reactive(new Set<number>())

/** 最近新建的任务（列表据此滚动到它、高亮一下） */
export const latestTaskId = ref(0)

export interface TaskUpdate {
    task_id: number
    /** [开始, 结束]，清除时为 [] */
    times?: string[]
    [key: string]: unknown
}

function warn(error: unknown) {
    console.warn('[task]', error)
}

async function withBusy<T>(taskId: number, run: () => Promise<T>): Promise<T> {
    const timer = setTimeout(() => busyTasks.add(taskId), BUSY_DELAY)
    try {
        return await run()
    } finally {
        clearTimeout(timer)
        busyTasks.delete(taskId)
    }
}

/** 失败时重新拉任务（还原界面上先改的值）再抛出 */
async function orReload<T>(taskId: number, run: () => Promise<T>): Promise<T> {
    try {
        return await run()
    } catch (error) {
        useTaskStore().loadOne(taskId, {archived: 'all'}).catch(warn)
        throw error
    }
}

/** 记一次浏览历史，失败不管 */
export function saveTaskBrowse(taskId: number): void {
    post('users/task/browse_save', {task_id: taskId}).catch(warn)
}

/** 主任务详情打开后：拉描述、附件、子任务，记浏览历史（失败不管） */
export function loadTaskDetail(taskId: number): void {
    const detail = useTaskDetailStore()
    detail.loadContent(taskId).catch(warn)
    detail.loadFiles(taskId).catch(warn)
    useTaskStore().load({parent_id: taskId}).catch(warn)
    saveTaskBrowse(taskId)
}

/**
 * 改任务；confirmed 为调用方已确认过改时间。用户取消确认时返回 null
 * 接口报 -4005 / -4006（要选结束 / 开始状态）时同样抛出 ApiError，由调用方弹状态选择
 */
export async function updateTask(data: TaskUpdate, {confirmed = false} = {}): Promise<ApiResponse<Task> | null> {
    const store = useTaskStore()
    if (data.times && !confirmed) {
        const tip = timesConfirm(store.tasks, data.task_id, data.times)
        if (tip && !await dialog.confirm(tip)) {
            return null
        }
    }
    const result = await withBusy(data.task_id, () => orReload(data.task_id, () => post<Task>('project/task/update', data)))
    store.save(result.data)
    if (result.data.parent_id > 0) {
        store.loadSubData(result.data.parent_id).catch(warn)
    }
    saveTaskBrowse(data.task_id)
    return result
}

/** 归档 / 还原归档 */
export async function archiveTask(taskId: number, recovery = false): Promise<string> {
    const {data, msg} = await withBusy(taskId, () => orReload(taskId, () => post<Task>('project/task/archived', {task_id: taskId, ...recovery ? {type: 'recovery'} : {}})))
    useTaskStore().save(data)
    saveTaskBrowse(taskId)
    return msg
}

/** 还原已删除的任务（之后打开任务时会重新拉取） */
export async function restoreTask(taskId: number): Promise<string> {
    const {msg} = await withBusy(taskId, () => post('project/task/remove', {task_id: taskId, type: 'recovery'}))
    saveTaskBrowse(taskId)
    return msg
}

export async function removeTask(taskId: number): Promise<string> {
    const {msg} = await withBusy(taskId, () => orReload(taskId, () => post('project/task/remove', {task_id: taskId})))
    const store = useTaskStore()
    if (store.viewing === taskId) {
        store.viewing = 0
    }
    store.forget([taskId])
    saveTaskBrowse(taskId)
    return msg
}

/** 子任务升为主任务，返回升级后的任务 ID */
export async function upgradeSubtask(taskId: number): Promise<{id: number, msg: string}> {
    const {data, msg} = await withBusy(taskId, () => orReload(taskId, () => post<{task?: Task, parent?: Task}>('project/task/upgrade', {task_id: taskId})))
    const store = useTaskStore()
    const tasks = [data.task, data.parent].filter((task): task is Task => !!task)
    if (tasks.length > 0) {
        store.save(tasks)
    }
    return {id: data.task?.id ?? taskId, msg}
}

type AddedTask = Task & {is_visible?: number, new_column?: ProjectColumn}

/** 新建主任务；自己看不到（可见性不含自己）时不存本地 */
export async function addTask(data: Record<string, unknown>): Promise<ApiResponse<AddedTask>> {
    const result = await post<AddedTask>('project/task/add', data, {spinner: 600})
    if (result.data.is_visible === 1) {
        useTaskStore().added(result.data)
    }
    latestTaskId.value = result.data.id
    return result
}

/** 新建子任务 */
export async function addSubTask(parentId: number, name: string): Promise<ApiResponse<AddedTask>> {
    const result = await post<AddedTask>('project/task/addsub', {task_id: parentId, name}, {spinner: 600})
    useTaskStore().added(result.data)
    return result
}

/** 任务对话的 ID，还没有对话时先创建 */
export async function ensureTaskDialog(task: Pick<Task, 'id' | 'dialog_id'>): Promise<number> {
    if (task.dialog_id) {
        return task.dialog_id
    }
    const {data} = await post<{id: number, dialog_id: number, dialog_data: DialogPatch}>('project/task/dialog', {task_id: task.id})
    useTaskStore().save({id: data.id, dialog_id: data.dialog_id})
    useDialogStore().save(data.dialog_data)
    return data.dialog_id
}

export interface SendTaskTargets {
    userids: number[]
    dialogids: number[]
}

/** 发送任务到会话（附言可空），发出的消息存进本地 */
export async function sendTask(taskId: number, targets: SendTaskTargets, leaveMessage: string): Promise<string> {
    const {data, msg} = await post<{msgs?: DialogMessage[]}>('dialog/msg/sendtaskid', {...targets, leave_message: leaveMessage, task_id: taskId})
    const sent = data.msgs ?? []
    useMessageStore().save(sent)
    const dialogs = useDialogStore()
    sent.forEach(message => dialogs.updateLastMsg(message))
    saveTaskBrowse(taskId)
    return msg
}

/** 移动后要选状态（目标项目有工作流时） */
export const MOVE_NEED_FLOW = 102
/** 跨项目移动/复制时目标项目存在必填自定义字段未填写 */
export const MOVE_NEED_FIELDS = 103

export interface MoveTaskData {
    task_id: number
    project_id: number
    column_id: number
    /** 目标项目的工作流状态，没有工作流为 0 */
    flow_item_id: number
    owner: number[]
    assist: number[]
    /** 没有工作流时改完成 / 未完成，不传为不变 */
    completed?: boolean
    /** 跨项目移动/复制补充或覆盖的自定义字段值 */
    custom_fields?: Record<string, unknown>
}

/** 移动或复制（copy）任务 */
export async function moveTask({completed, ...data}: MoveTaskData, copy: boolean): Promise<string> {
    const result = await post<Task>(copy ? 'project/task/copy' : 'project/task/move', {...data, ...completed === undefined ? {} : {completed: completed ? 1 : 0}})
    useTaskStore().save(result.data)
    saveTaskBrowse(data.task_id)
    return result.msg
}

/** 按动态把工作流状态重置回当时 */
export async function resetTaskFromLog(logId: number): Promise<string> {
    const {data, msg} = await post<Task>('project/task/resetfromlog', {id: logId})
    useTaskStore().save(data)
    return msg
}
