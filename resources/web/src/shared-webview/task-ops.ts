/**
 * App 原生任务详情页的任务操作与描述（见 bridge.md「任务」）
 * - 只调接口、更新 store，不弹网页的提示与确认框（原生页盖在网页上面，看不见）：要确认的把提示返回给原生，原生确认后带 confirmed 再调；成功提示由原生显示
 * - 状态切换同网页任务菜单：有工作流时在可流转的状态间切换，没有时完成 / 标记未完成；要选结束 / 开始状态时把可选的返回给原生
 * - 描述在原生页按块结构显示，勾选待办改的是描述 HTML 里对应的 li
 */
import {ApiError, get, post} from '@/api/client'
import {$L} from '@/i18n'
import {serverNow, msToServerTime, serverTimeToMs} from '@/system/server-time'
import {archiveTask, removeTask, updateTask, upgradeSubtask, type TaskUpdate} from '@/task/actions'
import {useTaskDetailStore} from '@/task/detail'
import {flowTurns, loadFlow, type FlowItem} from '@/task/flows'
import {useTaskStore} from '@/task/store'
import {timesConfirm} from '@/task/times'
import type {Task} from '@/task/types'
import {useUserStore} from '@/user/store'
import {apiUrl} from '@/platform/url'
import {loadNativeUsers} from './data'
import {invalidParams} from './dialog-session'
import {editorPage} from './editor-page'
import {htmlBlocks} from './msg-body'
import {openNativeTask} from './task-session'

const NEED_END_FLOW = -4005
const NEED_START_FLOW = -4006
const HISTORY_PAGE_SIZE = 20

interface TimesParams {
    id: unknown
    start?: unknown
    end?: unknown
    desc?: unknown
    confirmed?: boolean
}

/** 任务 id → 上次让用户选的结束 / 开始状态（不一定在当前工作流缓存里） */
const choices = new Map<number, FlowItem[]>()

function cachedTask(id: unknown): Task {
    const task = useTaskStore().find(Number(id))
    if (!task) {
        throw new Error($L('任务不存在'))
    }
    return task
}

const nativeFlowItem = ({id, name, color, status}: FlowItem) => ({id, name: name || '', color: color || '', status: status || ''})

/** 毫秒时间戳 → 接口的时间，0 为清除 */
const timeAt = (ms: unknown) => Number(ms) > 0 ? msToServerTime(Number(ms)) : ''

const completeAt = (complete: boolean) => complete ? serverNow().format('YYYY-MM-DD HH:mm:ss') : false

/** 已确认（或不用确认）后保存；用户在网页的取消不会出现（confirmed 跳过确认框） */
async function save(data: TaskUpdate) {
    const result = await updateTask(data, {confirmed: true})
    return {msg: result?.msg ?? ''}
}

/** 改计划时间（领取任务同时设负责人）：要确认时先返回提示 */
function saveTimes(task: Task, {start, end, desc, confirmed}: TimesParams, extra: Record<string, unknown> = {}) {
    const times = [timeAt(start), timeAt(end), String(desc ?? '')]
    if (!confirmed) {
        const confirm = timesConfirm(useTaskStore().tasks, task.id, times)
        if (confirm) {
            return {confirm}
        }
    }
    return save({task_id: task.id, ...extra, times})
}

async function statusMenu({id}: {id: unknown}) {
    const task = cachedTask(id)
    const turns = flowTurns(await loadFlow(task.id, task.project_id))
    if (turns.length > 0) {
        return {flow: turns.map(nativeFlowItem), current: task.flow_item_id || 0}
    }
    return {complete: !!task.complete_at}
}

/**
 * flowItemId 为选的工作流状态（菜单里的，或 choose 里的）；complete 没有工作流时为完成 / 标记未完成，
 * 与 flowItemId 同传表示从 choose 里选了结束 / 开始状态
 */
async function setStatus({id, flowItemId, complete}: {id: unknown, flowItemId?: unknown, complete?: unknown}) {
    const task = cachedTask(id)
    const store = useTaskStore()
    const target = Number(flowItemId) || 0
    const data: TaskUpdate = {task_id: task.id}
    let done: boolean | null = null
    if (target > 0) {
        const flow = await loadFlow(task.id, task.project_id)
        const item = flow.items.find(flowItem => flowItem.id === target) ?? choices.get(task.id)?.find(flowItem => flowItem.id === target)
        if (typeof complete === 'boolean') {
            done = complete
            data['complete_at'] = completeAt(complete)
        } else {
            if (!item || target === task.flow_item_id) {
                invalidParams()
            }
            const wasEnd = flow.items.find(flowItem => flowItem.id === flow.flow_item_id)?.status === 'end'
            if (wasEnd !== (item.status === 'end')) {
                done = !wasEnd
            }
        }
        Object.assign(data, {flow_item_id: target, flow_item_status: item?.status, flow_item_name: item?.name})
    } else if (typeof complete === 'boolean') {
        if (!!task.complete_at === complete) {
            return {msg: ''}
        }
        done = complete
        data['complete_at'] = completeAt(complete)
    } else {
        invalidParams()
    }
    try {
        const result = await save(data)
        if (done !== null) {
            if (done) {
                store.keepCompleted(task.id)
            } else {
                store.releaseCompleted(task.id)
            }
        }
        return result
    } catch (error) {
        const items = error instanceof ApiError && (error.ret === NEED_END_FLOW || error.ret === NEED_START_FLOW)
            ? (error.data as {flow_items?: unknown} | null)?.flow_items
            : undefined
        if (Array.isArray(items)) {
            choices.set(task.id, items as FlowItem[])
            return {choose: (items as FlowItem[]).map(nativeFlowItem)}
        }
        throw error
    }
}

/** 描述原文：没取回过时先取 */
async function contentHtml(id: number): Promise<string> {
    const detail = useTaskDetailStore()
    if (!detail.content(id)) {
        await detail.loadContent(id)
    }
    return detail.content(id)?.content ?? ''
}

async function saveContent({id, content}: {id: unknown, content: unknown}) {
    const taskId = Number(id)
    if (!(taskId > 0) || typeof content !== 'string') {
        invalidParams()
    }
    const result = await save({task_id: taskId, content})
    useTaskDetailStore().saveContent({task_id: taskId, content})
    return result
}

export function taskOpsHandlers() {
    return {
        'task.open': ({id}: {id: unknown}) => {
            const taskId = Number(id)
            if (!(taskId > 0)) {
                invalidParams()
            }
            openNativeTask(taskId)
            return true
        },
        'task.statusMenu': statusMenu,
        'task.setStatus': setStatus,
        // 改名、改颜色：没变的不提交
        'task.update': ({id, name, color}: {id: unknown, name?: unknown, color?: unknown}) => {
            const task = cachedTask(id)
            const data: TaskUpdate = {task_id: task.id}
            if (typeof name === 'string' && name !== task.name) {
                data['name'] = name
            }
            if (typeof color === 'string' && color !== (task.color ?? '')) {
                data['color'] = color
            }
            return Object.keys(data).length > 1 ? save(data) : {msg: ''}
        },
        'task.setTimes': (params: TimesParams) => saveTimes(cachedTask(params.id), params),
        // 领取任务：自己成为负责人并设计划时间
        'task.receive': ({id, start, end, confirmed}: TimesParams) => {
            const task = cachedTask(id)
            if ((task.task_user ?? []).some(item => item.owner === 1)) {
                throw new Error($L('任务已被领取'))
            }
            if (!(Number(start) > 0 && Number(end) > 0)) {
                throw new Error($L('请设置计划时间'))
            }
            return saveTimes(task, {id, start, end, confirmed}, {owner: [useUserStore().userId]})
        },
        'task.archive': async ({id, restore}: {id: unknown, restore?: boolean}) => ({msg: await archiveTask(cachedTask(id).id, !!restore)}),
        'task.remove': async ({id}: {id: unknown}) => ({msg: await removeTask(cachedTask(id).id)}),
        'task.upgrade': async ({id}: {id: unknown}) => ({msg: (await upgradeSubtask(cachedTask(id).id)).msg}),
        'task.favorited': async ({id}: {id: unknown}) => {
            const {data} = await get<{favorited?: boolean}>('users/favorite/check', {type: 'task', id: Number(id)})
            return !!data.favorited
        },
        'task.favorite': async ({id}: {id: unknown}) => {
            const {data, msg} = await post<{favorited?: boolean}>('users/favorite/toggle', {type: 'task', id: Number(id)})
            return {favorited: !!data.favorited, msg}
        },
        // id 为 0 是新建任务，原文由原生自带；页面以服务器站点为 baseUrl，描述里的相对地址照常显示
        'task.editorPage': async ({id}: {id: unknown}) => {
            const taskId = Number(id) || 0
            const [page, html] = await Promise.all([editorPage('task'), taskId > 0 ? contentHtml(taskId) : ''])
            return {page, html, base: apiUrl('../')}
        },
        'task.saveContent': saveContent,
        // index 为块结构里待办项的序号（正文所有 li 按先后的序号）
        'task.check': async ({id, index, checked}: {id: unknown, index: unknown, checked: unknown}) => {
            const taskId = Number(id)
            const doc = new DOMParser().parseFromString(await contentHtml(taskId), 'text/html')
            const li = doc.body.querySelectorAll('li')[Number(index)]
            if (!li?.parentElement?.classList.contains('tox-checklist')) {
                throw new Error($L('操作失败'))
            }
            li.classList.toggle('tox-checklist--checked', !!checked)
            return saveContent({id: taskId, content: doc.body.innerHTML})
        },
        // 新的在前，第一页第一条为当前版本
        'task.contentHistory': async ({id, page}: {id: unknown, page?: unknown}) => {
            const {data} = await get<{data?: {id: number, created_at?: string, desc?: string, userid?: number}[], current_page?: number, last_page?: number}>(
                'project/task/content_history', {task_id: Number(id), page: Number(page) || 1, pagesize: HISTORY_PAGE_SIZE},
            )
            const list = (data.data ?? []).map(item => ({id: item.id, createdAt: serverTimeToMs(item.created_at), desc: item.desc || '', userid: item.userid || 0}))
            return {list, users: await loadNativeUsers(list.map(item => item.userid)), hasMore: (data.current_page ?? 0) < (data.last_page ?? 0)}
        },
        'task.contentVersion': async ({id, historyId}: {id: unknown, historyId: unknown}) => {
            const {data} = await get<{content?: string}>('project/task/content', {task_id: Number(id), history_id: Number(historyId)})
            return htmlBlocks(data.content ?? '', useUserStore().userId)
        },
    }
}
