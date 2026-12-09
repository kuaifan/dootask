/**
 * App 原生任务详情页的属性操作（见 bridge.md「任务」）：标签、优先级、负责人、协助人员、可见性、重复周期、计划时间冲突
 * - 同 task-ops.ts 只调接口、更新 store，成功提示由原生显示
 * - 改人员后服务器还会调整任务成员、对话成员等，重取一次任务
 */
import {get} from '@/api/client'
import {languageName} from '@/i18n/language'
import {useProjectFieldStore} from '@/project/fields/store'
import {msToServerTime, serverTimeToMs} from '@/system/server-time'
import {updateTask, type TaskUpdate} from '@/task/actions'
import {groupConflicts, type ConflictTask} from '@/task/conflicts'
import {useTaskPriorityStore} from '@/task/priority'
import {useTaskStore} from '@/task/store'
import {tagExamples} from '@/task/tags/examples'
import {loadProjectTags, saveProjectTag} from '@/task/tags/tags'
import type {Task} from '@/task/types'
import {$L} from '@/i18n'
import {loadNativeUsers, toNativeMember, type MemberSource} from './data'
import {invalidParams} from './dialog-session'

/** 选项目成员时每页取多少（取完为止） */
const MEMBER_PAGE_SIZE = 100
const VISIBILITIES = [1, 2, 3]

interface MemberPage {
    data: MemberSource[]
    current_page: number
    last_page: number
}

function cachedTask(id: unknown): Task {
    const task = useTaskStore().find(Number(id))
    if (!task) {
        throw new Error($L('任务不存在'))
    }
    return task
}

const numbers = (value: unknown): number[] => Array.isArray(value) ? value.map(Number).filter(id => id > 0) : []

async function save(data: TaskUpdate, reload = false) {
    const result = await updateTask(data, {confirmed: true})
    if (reload) {
        useTaskStore().loadOne(data.task_id, {archived: 'all'}).catch(() => undefined)
    }
    return {msg: result?.msg ?? ''}
}

/** 系统设置的优先级，没取过时先取 */
export async function priorityList() {
    const store = useTaskPriorityStore()
    if (store.list.length === 0) {
        await store.load()
    }
    return store.list
}

/** 一组负责人在 start ~ end（毫秒时间戳）里已有的任务，按人、项目分组；excludeId 为不算在内的任务（改时间时是任务自己） */
export async function ownerConflicts(owners: readonly number[], start: unknown, end: unknown, excludeId = 0) {
    if (owners.length === 0 || !(Number(start) > 0 && Number(end) > 0)) {
        return {list: [], users: []}
    }
    const {data} = await get<{data?: ConflictTask[]}>('project/task/easylists', {
        userid: owners,
        timerange: [msToServerTime(Number(start)), msToServerTime(Number(end))],
        taskid: excludeId || undefined,
    })
    const list = groupConflicts(owners, data.data ?? []).map(({userid, projects}) => ({
        userid,
        projects: projects.map(project => ({
            name: project.project_name || '',
            tasks: project.list.map(task => ({id: task.id, name: task.name || '', startAt: serverTimeToMs(task.start_at), endAt: serverTimeToMs(task.end_at)})),
        })),
    }))
    return {list, users: await loadNativeUsers(list.map(item => item.userid))}
}

/** 项目成员（选负责人、协助人员、可见成员用） */
async function projectMembers(projectId: number) {
    const list: MemberSource[] = []
    for (let page = 1; ; page++) {
        const {data} = await get<MemberPage>('users/search', {keys: {project_id: projectId}, page, pagesize: MEMBER_PAGE_SIZE})
        list.push(...data.data ?? [])
        if (!(data.current_page < data.last_page)) {
            break
        }
    }
    return list.map(toNativeMember)
}

/** 全部成员（成员型自定义字段 scope='all' 用；最多拉前 5 页避免卡顿） */
async function allMembers() {
    const list: MemberSource[] = []
    for (let page = 1; page <= 5; page++) {
        const {data} = await get<MemberPage>('users/search', {page, pagesize: MEMBER_PAGE_SIZE})
        list.push(...data.data ?? [])
        if (!(data.current_page < data.last_page)) {
            break
        }
    }
    return list.map(toNativeMember)
}

export function taskPropsHandlers() {
    return {
        'task.tags': async ({id}: {id: unknown}) => (await loadProjectTags(cachedTask(id).project_id))
            .map(({name, desc, color}) => ({name: name || '', desc: desc || '', color: color || ''})),
        'task.saveTag': async ({id, name, desc, color}: {id: unknown, name: unknown, desc?: unknown, color: unknown}) => {
            const draft = {project_id: cachedTask(id).project_id, name: String(name ?? ''), desc: String(desc ?? ''), color: String(color ?? '')}
            const {data, msg} = await saveProjectTag(draft)
            return {tag: {name: data.name || draft.name, desc: data.desc || '', color: data.color || draft.color}, msg}
        },
        'task.exampleTags': () => tagExamples(languageName),
        // 按名称识别：[{name, color}]
        'task.setTags': ({id, tags}: {id: unknown, tags: unknown}) => {
            const list = (Array.isArray(tags) ? tags as {name?: unknown, color?: unknown}[] : []).map(({name, color}) => ({name: String(name ?? ''), color: String(color ?? '')}))
            return save({task_id: cachedTask(id).id, task_tag: list})
        },
        'task.priorities': async () => (await priorityList()).map(({priority, name, color, days, is_default: isDefault}) => ({
            level: priority,
            name,
            color,
            days: Math.max(0, Number(days) || 0),
            isDefault: isDefault === 1,
        })),
        'task.setPriority': async ({id, level}: {id: unknown, level: unknown}) => {
            const task = cachedTask(id)
            const item = (await priorityList()).find(({priority}) => priority === Number(level))
            if (!item) {
                invalidParams()
            }
            return save({task_id: task.id, p_level: item.priority, p_name: item.name, p_color: item.color})
        },
        // projectId 不传为任务所在项目（移动、复制时传目标项目，新建任务只传 projectId）
        'task.members': ({id, projectId}: {id?: unknown, projectId?: unknown}) => projectMembers(Number(projectId) || cachedTask(id).project_id),
        'task.allMembers': () => allMembers(),
        'task.setCustomFields': async ({id, values}: {id: unknown, values: unknown}) => {
            const task = cachedTask(id)
            if (!values || typeof values !== 'object' || Array.isArray(values)) {
                invalidParams()
            }
            const {msg} = await useProjectFieldStore().updateTaskFields(task.id, values as Record<string, unknown>)
            return {msg}
        },
        'task.setOwners': ({id, owners}: {id: unknown, owners: unknown}) => {
            const list = numbers(owners)
            return save({task_id: cachedTask(id).id, owner: list.length > 0 ? list : ''}, true)
        },
        'task.setAssists': ({id, assists}: {id: unknown, assists: unknown}) => {
            const list = numbers(assists)
            return save({task_id: cachedTask(id).id, assist: list.length > 0 ? list : false}, true)
        },
        // 1 项目人员 / 2 任务人员 / 3 指定成员（users 为指定的人）
        'task.setVisibility': ({id, visibility, users}: {id: unknown, visibility: unknown, users?: unknown}) => {
            const task = cachedTask(id)
            const value = Number(visibility)
            const appointor = numbers(users)
            if (!VISIBILITIES.includes(value) || (value === 3 && appointor.length === 0)) {
                invalidParams()
            }
            return save({task_id: task.id, visibility: value, visibility_appointor: value === 3 ? appointor : []})
        },
        // never / day / weekdays / week / twoweeks / month / year，或每几天（数字字符串）
        'task.setLoop': ({id, loop}: {id: unknown, loop: unknown}) => save({task_id: cachedTask(id).id, loop: String(loop ?? '')}),
        'task.conflicts': ({id, start, end}: {id: unknown, start: unknown, end: unknown}) => {
            const task = cachedTask(id)
            const owners = (task.task_user ?? []).filter(item => item.owner === 1).map(item => item.userid)
            return ownerConflicts(owners, start, end, task.id)
        },
    }
}
