/**
 * App 原生任务详情页的附件、子任务、关联任务、讨论、发送 / 移动 / 复制、动态与流转（见 bridge.md「任务」）
 * - 附件即任务对话里发过的文件：上传是往任务对话发文件消息（原生自己上传），服务器随之记为任务附件
 * - 发送的目标同转发（"d:会话id" / "u:用户id"），AI 新会话开关与转发共用上次的选择
 * - 动态、流转记录里的变化整理成原生直接显示的结构
 */
import {useLocalStorage} from '@vueuse/core'
import {get, post} from '@/api/client'
import {startAiSessions} from '@/dialog/forward/forward'
import {saveSent} from '@/dialog/sending'
import type {DialogMessage} from '@/dialog/types'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {fetchMoveFieldPreview} from '@/project/fields/api'
import {useProjectFieldStore} from '@/project/fields/store'
import {logChanges, logResetFlow, logSubtask, type LogChange, type ProjectLog} from '@/project/logs'
import {useOwnerViewStore} from '@/project/owner-view'
import {serverTimeToMs} from '@/system/server-time'
import {addSubTask, ensureTaskDialog, moveTask, resetTaskFromLog, sendTask} from '@/task/actions'
import {useTaskDetailStore} from '@/task/detail'
import {loadFlow} from '@/task/flows'
import {assignableUsers, assignOwners, fetchAssignOptions, fetchHandoffs, flowChanged, handoffFlowName, ownersChanged, sourceLabel, stateChanges, type HandoffRecord} from '@/task/handoff'
import {removeRelatedTask} from '@/task/related'
import {useTaskStore} from '@/task/store'
import type {Task, TaskFile} from '@/task/types'
import {useUserStore} from '@/user/store'
import {loadNativeUsers, openFileWeb, uploadTarget} from './data'
import {invalidParams} from './dialog-session'
import {msgContent, msgRefUserids} from './msg-body'
import {toNativeCustomField} from './task-session'

const PAGE_SIZE = 10
/** 讨论显示的条数 */
const DISCUSSION_SIZE = 3
/** 讨论多取一些，去掉系统消息后还够显示 */
const DISCUSSION_TAKE = 20

interface SendParams {
    id: unknown
    targets?: unknown
    message?: unknown
    aiNew?: boolean
    aiUserids?: unknown
}

interface MoveParams {
    id: unknown
    copy?: boolean
    projectId: unknown
    columnId: unknown
    flowItemId?: unknown
    complete?: unknown
    owners?: unknown
    assists?: unknown
    customFields?: unknown
}

type NativeLogChange
    = | {type: 'value', text: string}
        | {type: 'tags', tags: {name: string, color: string}[]}
        | {type: 'users', ids: number[], names: string[]}

function cachedTask(id: unknown): Task {
    const task = useTaskStore().find(Number(id))
    if (!task) {
        throw new Error($L('任务不存在'))
    }
    return task
}

function cachedFile(id: unknown): TaskFile {
    const file = useTaskDetailStore().files.find(item => item.id === Number(id))
    if (!file) {
        throw new Error($L('文件不存在或已被删除'))
    }
    return file
}

const numbers = (value: unknown): number[] => Array.isArray(value) ? value.map(Number).filter(id => id > 0) : []

/** 动态里的变化 → 原生显示的片段；链接只用来取描述历史版本（historyId） */
function nativeChange(change: LogChange): NativeLogChange | null {
    switch (change.type) {
        case 'tags':
            return {type: 'tags', tags: change.data.map(({name, color}) => ({name: name || '', color: color || ''}))}
        case 'user':
            return {
                type: 'users',
                ids: change.data.filter(item => /^\d+$/.test(String(item))).map(Number),
                names: change.data.filter(item => !/^\d+$/.test(String(item))).map(String),
            }
        case 'value':
            return {type: 'value', text: change.data}
        default:
            return null
    }
}

function toNativeLog(log: ProjectLog) {
    const changes = logChanges(log.record)
    const link = changes.find(change => change.type === 'link')
    const history = link ? /[?&]history_id=(\d+)/.exec(link.data.url || '') : null
    const subtask = logSubtask(log.record)
    return {
        id: log.id,
        userid: log.userid || 0,
        at: serverTimeToMs(log.created_at),
        detail: log.detail || '',
        changes: changes.map(nativeChange).filter((change): change is NativeLogChange => !!change),
        historyId: history ? Number(history[1]) : 0,
        subtask: subtask ? {id: subtask.id, name: subtask.name || ''} : null,
        resetTo: logResetFlow(log.record),
    }
}

function toNativeHandoff(item: HandoffRecord) {
    const {before, after, note} = item.record
    return {
        id: item.id,
        userid: item.userid || 0,
        at: serverTimeToMs(item.created_at),
        label: sourceLabel(item),
        owners: ownersChanged(item) ? {before: before ? before.owners : null, after: after.owners} : null,
        flow: flowChanged(item) ? [handoffFlowName(before?.flow_item_name), handoffFlowName(after.flow_item_name)] : null,
        states: stateChanges(item),
        note: note || '',
    }
}

/** 附件的下载地址（带身份；负责人视角开启时带部门范围） */
function fileUrl(file: TaskFile): string {
    const url = new URL(apiUrl('project/task/filedown'))
    url.searchParams.set('file_id', String(file.id))
    url.searchParams.set('token', useUserStore().token)
    const departments = useOwnerViewStore().query()
    if (departments) {
        url.searchParams.set('department_owner_ids', departments)
    }
    return url.href
}

export function taskItemsHandlers() {
    const aiNew = useLocalStorage('forwarder.ainew', true)

    return {
        'task.fileUrl': ({id}: {id: unknown}) => {
            const file = cachedFile(id)
            return {url: fileUrl(file), name: file.name || String(file.id)}
        },
        'task.openFile': ({id}: {id: unknown}) => {
            const file = cachedFile(id)
            openFileWeb(`/single/file/task/${file.id}`, file.name, file.size)
            return true
        },
        // 先从列表移除，失败时重新取回
        'task.deleteFile': async ({id}: {id: unknown}) => {
            const file = cachedFile(id)
            const detail = useTaskDetailStore()
            detail.forgetFiles([file.id])
            try {
                await post('project/task/filedelete', {file_id: file.id})
            } catch (error) {
                detail.loadFiles(file.task_id).catch(() => undefined)
                throw error
            }
            return true
        },
        'task.dialog': async ({id}: {id: unknown}) => ({dialogId: await ensureTaskDialog(cachedTask(id))}),
        // 发到任务对话，图片也记为附件
        'task.uploadTarget': async ({id}: {id: unknown}) => uploadTarget(await ensureTaskDialog(cachedTask(id)), true),
        // 原生上传成功：接口返回的消息存入缓存（附件随之刷新）
        'task.fileSent': ({data}: {data: unknown}) => {
            const message = data as DialogMessage | null
            if (!message || typeof message !== 'object' || !(Number(message.id) > 0)) {
                invalidParams()
            }
            saveSent(message, false)
            return true
        },
        'task.addSub': async ({id, name}: {id: unknown, name: unknown}) => {
            const task = cachedTask(id)
            const text = String(name ?? '').trim()
            if (!text) {
                throw new Error($L('任务描述不能为空'))
            }
            const {data} = await addSubTask(task.id, text)
            return {id: data.id}
        },
        // 解除后让订阅中的页面（及网页详情）重新取关联列表
        'task.removeRelated': async ({id, relatedId}: {id: unknown, relatedId: unknown}) => {
            const task = cachedTask(id)
            await removeRelatedTask(task.id, Number(relatedId))
            useTaskDetailStore().relationChanged(task.id)
            return true
        },
        'task.send': async ({id, targets, message, aiNew: startNew, aiUserids}: SendParams) => {
            const task = cachedTask(id)
            const list = Array.isArray(targets) ? targets.map(String) : []
            if (list.length === 0) {
                invalidParams()
            }
            const pick = (prefix: string) => list.filter(item => item.startsWith(prefix)).map(item => Number(item.slice(prefix.length)))
            if (typeof startNew === 'boolean') {
                aiNew.value = startNew
                if (startNew) {
                    await startAiSessions(numbers(aiUserids))
                }
            }
            return {msg: await sendTask(task.id, {dialogids: pick('d:'), userids: pick('u:')}, String(message ?? ''))}
        },
        // 目标项目的工作流状态，没有工作流时为空
        'task.moveFlow': async ({id, projectId}: {id: unknown, projectId: unknown}) => {
            const flow = await loadFlow(cachedTask(id).id, Number(projectId) || 0)
            return flow.items.map(({id: itemId, name, color, status}) => ({id: itemId, name: name || '', color: color || '', status: status || ''}))
        },
        // 跨项目移动 / 复制自定义字段预检（保留、丢弃、目标新增默认/必填项）
        'task.movePreview': async ({id, projectId}: {id: unknown, projectId: unknown}) => {
            const task = cachedTask(id)
            const targetId = Number(projectId) || 0
            if (task.parent_id > 0 || !(targetId > 0) || targetId === task.project_id) {
                return {kept: [], dropped: [], added: [], users: []}
            }
            const preview = await fetchMoveFieldPreview(task.id, targetId)
            const userIds: number[] = []
            const collectUsers = (type: string, value: unknown) => {
                if (type === 'user' && Array.isArray(value)) {
                    for (const uid of value) {
                        if (Number(uid) > 0) {
                            userIds.push(Number(uid))
                        }
                    }
                }
            }
            const kept = preview.kept.map(item => {
                collectUsers(item.type, item.value)
                return {
                    fieldId: item.field_id,
                    name: item.name,
                    display: item.display,
                    filteredUserIds: item.filtered_user_ids,
                    needsRefill: item.needs_refill,
                    field: toNativeCustomField(item.field, item.value),
                }
            })
            const dropped = preview.dropped.map(item => ({
                fieldId: item.field_id,
                name: item.name,
                display: item.display,
            }))
            const added = preview.added.map(item => {
                collectUsers(item.field.type, item.default_value)
                return {
                    fieldId: item.field_id,
                    hasDefault: item.has_default,
                    required: item.is_required,
                    needsInput: item.needs_input,
                    field: toNativeCustomField(item.field, item.default_value),
                }
            })
            return {kept, dropped, added, users: await loadNativeUsers(userIds)}
        },
        // 目标项目有工作流时 flowItemId 必填，没有时 complete 改完成 / 未完成，不传为不变
        'task.move': async ({id, copy, projectId, columnId, flowItemId, complete, owners, assists, customFields}: MoveParams) => {
            const task = cachedTask(id)
            const flowItem = Number(flowItemId) || 0
            const custom = customFields && typeof customFields === 'object' && !Array.isArray(customFields)
                ? customFields as Record<string, unknown>
                : undefined
            const targetProjectId = Number(projectId)
            const msg = await moveTask({
                task_id: task.id,
                project_id: targetProjectId,
                column_id: Number(columnId),
                flow_item_id: flowItem,
                owner: numbers(owners),
                assist: numbers(assists),
                ...!flowItem && typeof complete === 'boolean' ? {completed: complete} : {},
                ...custom && Object.keys(custom).length > 0 ? {custom_fields: custom} : {},
            }, !!copy)
            if (!copy && targetProjectId > 0) {
                await Promise.all([
                    useProjectFieldStore().load(targetProjectId).catch(() => undefined),
                    useTaskStore().loadOne(task.id).catch(() => undefined),
                ])
            }
            return {msg}
        },
        // 任务对话最新的几条（不含系统消息，按时间先后）；还没有对话时为空，不创建对话
        'task.discussion': async ({id}: {id: unknown}) => {
            const task = cachedTask(id)
            if (!task.dialog_id) {
                return {list: [], users: []}
            }
            const {data} = await post<{data?: DialogMessage[]}>('dialog/msg/latest', {dialogs: [{id: task.dialog_id, latest_id: 0}], take: DISCUSSION_TAKE})
            const userId = useUserStore().userId
            const list = (data.data ?? [])
                .map(message => ({id: message.id, userid: message.userid, at: serverTimeToMs(message.created_at), body: msgContent(message, userId).body}))
                .filter(item => item.body.kind !== 'system')
                .slice(0, DISCUSSION_SIZE)
                .reverse()
            const userids = list.flatMap(item => [item.userid, ...msgRefUserids({body: item.body, reply: null, forward: null})])
            return {list, users: await loadNativeUsers(userids)}
        },
        'task.logs': async ({id, page}: {id: unknown, page?: unknown}) => {
            const task = cachedTask(id)
            const {data} = await get<{data?: ProjectLog[], current_page?: number, last_page?: number}>('project/log/lists', {task_id: task.id, page: Number(page) || 1, pagesize: PAGE_SIZE})
            const list = (data.data ?? []).map(toNativeLog)
            const userids = list.flatMap(item => [item.userid, ...item.changes.flatMap(change => change.type === 'users' ? change.ids : [])])
            return {list, users: await loadNativeUsers(userids), hasMore: (data.current_page ?? 0) < (data.last_page ?? 0)}
        },
        'task.resetFromLog': async ({logId}: {logId: unknown}) => ({msg: await resetTaskFromLog(Number(logId))}),
        'task.handoffs': async ({id, beforeId}: {id: unknown, beforeId?: unknown}) => {
            const page = await fetchHandoffs(cachedTask(id).id, Number(beforeId) || 0, PAGE_SIZE)
            const list = page.lists.map(toNativeHandoff)
            const userids = list.flatMap(item => [item.userid, ...item.owners ? [...item.owners.before ?? [], ...item.owners.after] : []])
            return {list, users: await loadNativeUsers(userids), hasMore: !!page.has_more, canAssign: !!page.can_assign}
        },
        'task.handoffOptions': async ({id}: {id: unknown}) => {
            const options = await fetchAssignOptions(cachedTask(id).id)
            const members = assignableUsers(options).map(user => ({
                userid: user.userid,
                nickname: user.nickname || '',
                userimg: String(user['userimg'] ?? ''),
                bot: false,
                online: false,
                key: (user.nickname || '').toLowerCase(),
            }))
            return {owners: options.owners, protected: options.protected, members, noteRequired: !!options.note_required, version: options.version}
        },
        // owners 为完整的目标负责人（含不可移除的）
        'task.assign': async ({id, owners, version, note}: {id: unknown, owners?: unknown, version?: unknown, note?: unknown}) => {
            const task = cachedTask(id)
            return {msg: await assignOwners(task.id, numbers(owners), String(version ?? ''), String(note ?? ''))}
        },
    }
}
