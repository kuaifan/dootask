/**
 * App 原生任务详情页的数据订阅（见 bridge.md「任务」）
 * - 原生任务页不自己请求接口：任务、描述、附件、子任务、关联任务、AI 员工均取自网页 store，与网页共用内存缓存与实时推送
 * - 每个打开的原生任务页是一个 session，打开期间监听该任务的数据，变化时推送 task.update（只带变化的部分）
 * - 打开的是子任务时改订它的主任务，focusId 为该子任务
 * - 网页点「领取任务」后打开原生页要弹出领取：已开着同一任务时直接推 task.receive，否则记下时间由随后的 task.watch 带上
 */
import {effectScope, onScopeDispose, watch, type EffectScope} from 'vue'
import {ApiError} from '@/api/client'
import {$L} from '@/i18n'
import {useColumnStore} from '@/project/columns'
import {taskFieldValue} from '@/project/fields/format'
import {useProjectFieldStore} from '@/project/fields/store'
import type {ProjectField} from '@/project/fields/types'
import {useProjectStore} from '@/project/store'
import {serverTimeToMs} from '@/system/server-time'
import {useSystemStore} from '@/system/settings'
import {saveTaskBrowse} from '@/task/actions'
import {DEFAULT_SWATCH, TASK_COLORS} from '@/task/colors'
import {useTaskDetailStore} from '@/task/detail'
import {useTaskEmployee, type TaskEmployee} from '@/task/detail/ai-employee'
import type {RelatedTask} from '@/task/related'
import {useTaskStore} from '@/task/store'
import type {Task, TaskFile} from '@/task/types'
import {useUserBasicStore} from '@/user/basic'
import {appLanguage, useUserStore} from '@/user/store'
import {invalidParams} from './dialog-session'
import {htmlBlocks, type Block} from './msg-body'
import {shellEmit, shellOpenNative} from './shell'
import {toNativeUser, type NativeUser} from './user'

/** 网页点了「领取任务」之后这么久内打开的原生页弹出领取 */
const RECEIVE_WAIT = 3000

interface TaskSession {
    taskId: number
    scope: EffectScope
    /** 交给 AI 员工的指派与可选员工（订阅开始后才有） */
    employee: TaskEmployee | null
    /** 上次推送的任务（JSON） */
    task: string
    /** 上次推送的描述 HTML，null 为还没推过 */
    content: string | null
    /** userid → 上次推送的用户（JSON），'' 为正在取 */
    users: Map<number, string>
}

interface Snapshot {
    task: NativeTask | null
    /** null 为描述还没取回 */
    content: string | null
    userids: number[]
}

interface TaskUpdate {
    task?: NativeTask | null
    content?: Block[]
    users?: NativeUser[]
}

export type NativeTask = ReturnType<typeof toNativeTask> & {employee: ReturnType<typeof toNativeEmployee>}

const sessions = new Map<string, TaskSession>()
let receiveAt = 0

/** 任务所在主任务 id 订阅中的页面 */
export function taskSessionsOf(taskId: number): string[] {
    return [...sessions].filter(([, state]) => state.taskId === taskId).map(([session]) => session)
}

const timeOf = (value: string | null | undefined) => value ? serverTimeToMs(value) : 0

type FlowSource = Pick<Task, 'flow_item_id' | 'flow_item_name' | 'flow_item_status' | 'flow_item_color'>

export function nativeFlow(item: FlowSource) {
    return item.flow_item_name
        ? {id: item.flow_item_id || 0, name: item.flow_item_name, color: item.flow_item_color || '', status: item.flow_item_status || ''}
        : null
}

/** 负责人（owner 1）或协助人（owner 0），先加入的在前 */
function membersOf(task: Task, owner: number): number[] {
    return (task.task_user ?? [])
        .filter(item => item.owner === owner)
        .sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
        .map(item => item.userid)
}

function toNativeFile(file: TaskFile) {
    return {
        id: file.id,
        name: file.name || '',
        ext: file.ext || '',
        size: file.size || 0,
        path: file.path || '',
        thumb: file.thumb || '',
        userid: file.userid || 0,
        createdAt: timeOf(file.created_at),
    }
}

function toNativeSubtask(task: Task) {
    return {
        id: task.id,
        name: task.name || '',
        completeAt: timeOf(task.complete_at),
        startAt: timeOf(task.start_at),
        endAt: timeOf(task.end_at),
        flow: nativeFlow(task),
        owners: membersOf(task, 1),
    }
}

function toNativeRelated(item: RelatedTask) {
    const {task} = item
    return {
        id: item.related_task_id,
        name: task.name || '',
        projectId: task.project_id || 0,
        projectName: task.project_name || '',
        columnName: task.column_name || '',
        completeAt: timeOf(task.complete_at),
        archivedAt: timeOf(task.archived_at),
        flow: nativeFlow(task),
        mention: !!item.mention,
        mentionedBy: !!item.mentioned_by,
    }
}

export function toNativeCustomField(field: ProjectField, value: unknown) {
    return {
        id: field.id,
        scope: field.scope,
        name: field.name || '',
        type: field.type,
        description: field.description || '',
        config: field.config ?? {},
        defaultValue: field.default_value ?? null,
        required: !!field.is_required,
        value: value ?? null,
    }
}

function toNativeTask(task: Task, related: RelatedTask[]) {
    const tasks = useTaskStore()
    const files = useTaskDetailStore().taskFiles(task.id).sort((a, b) => b.id - a.id).map(toNativeFile)
    const subtasks = tasks.tasks.filter(item => item.parent_id === task.id).sort((a, b) => a.id - b.id).map(toNativeSubtask)
    const appointor = task['visibility_appointor']
    const customFields = task.parent_id > 0
        ? []
        : useProjectFieldStore()
                .fieldsOf(task.project_id)
                .filter(field => field.enabled)
                .map(field => toNativeCustomField(field, taskFieldValue(task, field.id)))
    return {
        id: task.id,
        name: task.name || '',
        projectId: task.project_id,
        projectName: String(task['project_name'] || useProjectStore().find(task.project_id)?.name || ''),
        columnId: task.column_id,
        columnName: String(task['column_name'] || useColumnStore().columns.find(column => column.id === task.column_id)?.name || ''),
        color: task.color || '',
        completeAt: timeOf(task.complete_at),
        archivedAt: timeOf(task.archived_at),
        startAt: timeOf(task.start_at),
        endAt: timeOf(task.end_at),
        flow: nativeFlow(task),
        priority: task.p_name ? {name: task.p_name, color: task.p_color || '', level: task.p_level || 0} : null,
        tags: (task.task_tag ?? []).map(({name, color}) => ({name: name || '', color: color || ''})),
        owners: membersOf(task, 1),
        assists: membersOf(task, 0),
        visibility: task.visibility || 1,
        visibilityUsers: (Array.isArray(appointor) ? appointor : []).map(Number).filter(userid => userid > 0),
        loop: task.loop && task.loop !== 'never' ? task.loop : '',
        loopAt: timeOf(task.loop_at),
        msgNum: task.msg_num || 0,
        dialogId: task.dialog_id || 0,
        fileNum: task.file_num || 0,
        readonly: !!task['department_readonly'],
        projectInvalid: Number(task['project_deleted']) === 1 ? 'deleted' : Number(task['project_archived']) === 1 ? 'archived' : '',
        files,
        subtasks,
        related: related.map(toNativeRelated),
        customFields,
    }
}

/** 交给 AI 员工：当前指派（没有为 null）与能交给的员工（已有指派、不能交时为空） */
function toNativeEmployee(employee: TaskEmployee | null) {
    const current = employee?.assignment.value
    const assignment = current && {
        userid: current.employee.userid,
        name: current.employee.name,
        avatar: current.employee.avatar,
        assigner: current.userid,
        status: current.status,
        error: current.error,
    }
    return {
        assignment: assignment || null,
        options: (employee?.options.value ?? []).map(({userid, name, avatar}) => ({userid, name, avatar})),
    }
}

/** 任务在 store 里的当前数据（读到的字段即为监听的依赖） */
function collect(taskId: number, related: RelatedTask[], employee: TaskEmployee | null = null): Snapshot {
    const cached = useTaskStore().find(taskId)
    if (!cached) {
        return {task: null, content: null, userids: []}
    }
    const task: NativeTask = {...toNativeTask(cached, related), employee: toNativeEmployee(employee)}
    const content = useTaskDetailStore().content(taskId)
    const customUserIds = task.customFields.flatMap(field =>
        field.type === 'user' && Array.isArray(field.value) ? field.value.map(Number) : [],
    )
    const userids = [...new Set([
        ...task.owners,
        ...task.assists,
        ...task.visibilityUsers,
        ...task.files.map(file => file.userid),
        ...task.subtasks.flatMap(subtask => subtask.owners),
        ...customUserIds,
    ])].filter(userid => userid > 0)
    return {task, content: content ? content.content || '' : null, userids}
}

/** 与上次推送的对比，只留变化的部分；本地没有缓存的用户先取，取回后经监听再推送 */
function diff(state: TaskSession, data: Snapshot): TaskUpdate {
    const update: TaskUpdate = {}
    const sign = JSON.stringify(data.task)
    if (state.task !== sign) {
        state.task = sign
        update.task = data.task
    }
    if (data.content !== null && state.content !== data.content) {
        state.content = data.content
        update.content = htmlBlocks(data.content, useUserStore().userId)
    }
    const users: NativeUser[] = []
    for (const userid of data.userids) {
        const user = toNativeUser(userid)
        if (!user) {
            if (!state.users.has(userid)) {
                state.users.set(userid, '')
                useUserBasicStore().load(userid).catch(() => undefined)
            }
            continue
        }
        const userSign = JSON.stringify(user)
        if (state.users.get(userid) !== userSign) {
            state.users.set(userid, userSign)
            users.push(user)
        }
    }
    if (users.length > 0) {
        update.users = users
    }
    return update
}

function emitUpdate(session: string, update: TaskUpdate & {error?: string}) {
    if (Object.keys(update).length > 0) {
        shellEmit('task.update', {session, ...update})
    }
}

async function fetchTask(id: number): Promise<Task> {
    try {
        return await useTaskStore().loadOne(id, {archived: 'all'})
    } catch (error) {
        if (error instanceof ApiError && error.handled) {
            throw error
        }
        throw new Error(error instanceof ApiError && error.message ? error.message : $L('任务不存在'))
    }
}

/** 子任务打开它的主任务 */
function mainTaskId(id: number): number {
    const parentId = useTaskStore().find(id)?.parent_id ?? 0
    return parentId > 0 ? parentId : id
}

/** 页面数据（task.watch 的返回、打开时的首屏数据共用） */
function pageData(id: number, taskId: number, snapshot: Snapshot, content: Block[] | null) {
    const system = useSystemStore().settings
    return {
        taskId,
        focusId: taskId !== id ? id : 0,
        userId: useUserStore().userId,
        language: appLanguage(),
        defaultTime: system.task_default_time || ['09:00', '18:00'],
        colorList: TASK_COLORS.map(({name, color, primary}) => ({name: $L(name), value: color, swatch: primary || DEFAULT_SWATCH})),
        handoff: system.project_task_handoff === 'open',
        task: snapshot.task,
        content,
        users: snapshot.userids.map(toNativeUser).filter((user): user is NativeUser => !!user),
    }
}

/** 打开原生移动 / 复制任务弹窗时随带的任务（长按菜单里的任务都在缓存里） */
export function taskMovePreload({taskId}: {taskId: string}) {
    const cached = useTaskStore().find(Number(taskId))
    return cached ? toNativeTask(cached, []) : null
}

/** 打开原生任务页时随带的首屏数据：任务（及其主任务）在缓存里时才有，字段同 task.watch 的返回（不含 receive） */
export function taskPreload({taskId: value}: {taskId: string}) {
    const id = Number(value)
    const taskId = mainTaskId(id)
    if (!useTaskStore().find(id) || !useTaskStore().find(taskId)) {
        return null
    }
    const detail = useTaskDetailStore()
    const snapshot = collect(taskId, detail.relatedTasks(taskId))
    return pageData(id, taskId, snapshot, snapshot.content !== null ? htmlBlocks(snapshot.content, useUserStore().userId) : null)
}

/** 刚点了网页的「领取任务」 */
function takeReceive(): boolean {
    const pending = Date.now() - receiveAt < RECEIVE_WAIT
    receiveAt = 0
    return pending
}

function loadRelated(state: TaskSession) {
    useTaskDetailStore().loadRelated(state.taskId).catch(() => undefined)
}

/** 描述、附件、子任务、关联任务、项目自定义字段（取回后经监听推送） */
function loadDetails(state: TaskSession) {
    const detail = useTaskDetailStore()
    detail.loadContent(state.taskId).catch(() => undefined)
    detail.loadFiles(state.taskId).catch(() => undefined)
    useTaskStore().loadForParent(state.taskId).catch(() => undefined)
    const projectId = useTaskStore().find(state.taskId)?.project_id ?? 0
    if (projectId > 0) {
        useProjectFieldStore().load(projectId).catch(() => undefined)
    }
    loadRelated(state)
}

function unwatch(session: string) {
    const state = sessions.get(session)
    if (state) {
        sessions.delete(session)
        state.scope.stop()
    }
}

/**
 * 订阅任务：先回缓存里的数据（首屏立即可显示），再取最新数据，结果经 task.update 推送
 * task 为 null 表示任务已不在；content 为 null 为描述还没取回
 */
async function watchTask({session, id: value}: {session: string, id: unknown}) {
    const id = Number(value)
    if (!session || !(id > 0)) {
        invalidParams()
    }
    unwatch(session)
    const state: TaskSession = {taskId: 0, scope: effectScope(true), employee: null, task: '', content: null, users: new Map()}
    sessions.set(session, state)
    const tasks = useTaskStore()
    let fetched = 0
    if (!tasks.find(id)) {
        await fetchTask(id)
        fetched = id
    }
    const taskId = mainTaskId(id)
    if (!tasks.find(taskId)) {
        await fetchTask(taskId)
        fetched = taskId
    }
    // 等待取数据期间原生页可能已经关了
    if (sessions.get(session) !== state) {
        throw new Error('Session closed')
    }
    state.taskId = taskId
    const detail = useTaskDetailStore()
    state.scope.run(() => {
        onScopeDispose(tasks.protect(taskId))
        state.employee = useTaskEmployee(() => taskId)
    })
    const snapshot = collect(taskId, detail.relatedTasks(taskId), state.employee)
    const first = diff(state, snapshot)
    state.scope.run(() => {
        watch(() => collect(taskId, detail.relatedTasks(taskId), state.employee), data => emitUpdate(session, diff(state, data)))
        // 任务跨项目移动后，拉取目标项目的自定义字段定义（触发 collect 重新推送）
        watch(() => tasks.find(taskId)?.project_id, (next, prev) => {
            if (next && next !== prev) {
                useProjectFieldStore().load(next).catch(() => undefined)
            }
        })
        // 关联任务没有随任务推送，服务器只通知「有变化」
        watch(() => detail.relationVersion.get(taskId), () => loadRelated(state))
    })
    const latest = fetched === taskId ? Promise.resolve() : fetchTask(taskId)
    latest.then(() => {
        loadDetails(state)
        saveTaskBrowse(taskId)
    }).catch((error: Error) => {
        if (sessions.get(session) === state) {
            emitUpdate(session, {error: error.message})
        }
    })
    return {...pageData(id, taskId, snapshot, first.content ?? null), receive: takeReceive()}
}

/** 下拉刷新：取回任务本身后返回，描述等随后经 task.update 推送 */
async function refresh({session}: {session: string}) {
    const state = sessions.get(String(session ?? ''))
    if (!state?.taskId) {
        throw new Error($L('任务不存在'))
    }
    await fetchTask(state.taskId)
    loadDetails(state)
    return true
}

/**
 * 竖屏有原生任务页时交给原生页打开，返回 false 时调用方用网页任务弹窗
 * receive 为网页点了「领取任务」：原生页打开后弹出领取
 */
export function openNativeTask(id: number, receive = false): boolean {
    if (!shellOpenNative('task', {taskId: id})) {
        return false
    }
    if (receive) {
        // 已开着同一任务（原生页留在原页）：直接让它弹出
        const opened = taskSessionsOf(mainTaskId(id)).pop()
        if (opened) {
            shellEmit('task.receive', {session: opened})
        } else {
            receiveAt = Date.now()
        }
    }
    return true
}

/** 订阅中的任务页的员工指派（指派、审阅、收回后结果就地更新，随 task.update 推送） */
function employeeOf(id: unknown): TaskEmployee {
    const taskId = Number(id)
    const employee = [...sessions.values()].find(state => state.taskId === taskId && state.employee)?.employee
    if (!employee) {
        throw new Error($L('任务不存在'))
    }
    return employee
}

export function taskSessionHandlers() {
    return {
        'task.assignEmployee': async ({id, employee}: {id: unknown, employee: unknown}) => ({msg: await employeeOf(id).assign(Number(employee))}),
        'task.reviewEmployee': async ({id, action, feedback}: {id: unknown, action: unknown, feedback?: unknown}) => {
            if (action !== 'approve' && action !== 'revise' && action !== 'retry') {
                invalidParams()
            }
            return {msg: await employeeOf(id).review(action, String(feedback ?? ''))}
        },
        'task.recallEmployee': async ({id}: {id: unknown}) => ({msg: await employeeOf(id).cancel()}),
        'task.watch': watchTask,
        'task.refresh': refresh,
        'task.unwatch': ({session}: {session: string}) => {
            unwatch(String(session ?? ''))
            return true
        },
    }
}
