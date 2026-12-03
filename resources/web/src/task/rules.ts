/**
 * 任务数据的纯规则：工作流状态拆分、子任务展示合并、今日 / 超期补算、仪表盘分类
 */
import {dayjs, type Dayjs} from '@/utils/dayjs'
import type {Task, TaskPatch} from './types'

export interface FlowItem {
    status: string
    name: string
    color: string
}

/** 接口返回的工作流状态名称是 "status|name|color"，不含 | 的是已经拆过的，返回 null */
export function parseFlowName(raw: string | null | undefined): FlowItem | null {
    if (!raw?.includes('|')) {
        return null
    }
    const [status = '', name = '', color = ''] = raw.split('|')
    return {status, name, color}
}

/** 把补丁里的工作流状态名称拆成 flow_item_status / name / color */
export function normalizeFlow<T extends TaskPatch>(patch: T): T {
    const flow = parseFlowName(patch.flow_item_name)
    if (!flow) {
        return patch
    }
    return {...patch, flow_item_status: flow.status, flow_item_name: flow.name, flow_item_color: flow.color}
}

/** 列表展示用：主任务带上列表里自己的子任务，子任务的主任务也在列表里时只随主任务显示 */
export interface DisplayTask extends Task {
    /** 子任务单独显示（主任务不在列表里） */
    sub_top: boolean
    /** 列表里属于这个主任务的子任务 */
    sub_my: Task[]
}

/**
 * 子任务展示规则（项目看板、表格、仪表盘共用）
 * - 主任务在列表里的子任务不单独显示，挂到主任务的 sub_my
 * - 单独显示的子任务借用主任务的项目、列表、负责人等字段，标题、时间、完成状态、工作流状态用自己的
 */
export function mergeSubTasks(list: Task[], findTask: (id: number) => Task | undefined): DisplayTask[] {
    const ids = new Set(list.map(({id}) => id))
    const children = new Map<number, Task[]>()
    for (const task of list) {
        if (task.parent_id > 0) {
            children.set(task.parent_id, [...children.get(task.parent_id) ?? [], task])
        }
    }
    return list.filter(task => !(task.parent_id > 0 && ids.has(task.parent_id))).map(task => {
        if (task.parent_id === 0) {
            return {...task, sub_top: false, sub_my: children.get(task.id) ?? []}
        }
        const parent = findTask(task.parent_id)
        if (!parent) {
            return {...task, sub_top: true, sub_my: []}
        }
        return {
            ...parent,
            id: task.id,
            parent_id: task.parent_id,
            name: task.name,
            start_at: task.start_at,
            end_at: task.end_at,
            complete_at: task.complete_at,
            flow_item_id: task.flow_item_id,
            flow_item_name: task.flow_item_name,
            flow_item_status: task.flow_item_status,
            flow_item_color: task.flow_item_color,
            sub_top: true,
            sub_my: [],
        }
    })
}

/**
 * 跨天、过了截止时间后补上今日 / 超期标记（只会从 false 变 true，变回去由服务端数据决定）
 * now 是服务器时间；返回需要更新的补丁
 */
export function dueFlags(tasks: Task[], now: Dayjs): TaskPatch[] {
    const today = now.format('YYYY-MM-DD')
    const patches: TaskPatch[] = []
    for (const task of tasks) {
        if (!task.end_at) {
            continue
        }
        const end = dayjs(task.end_at)
        const patch: TaskPatch = {id: task.id}
        if (!task.today && end.format('YYYY-MM-DD') === today) {
            patch.today = true
        }
        if (!task.overdue && end.isBefore(now)) {
            patch.overdue = true
        }
        if (Object.keys(patch).length > 1) {
            patches.push(patch)
        }
    }
    return patches
}

export interface DashboardTasks {
    overdue: Task[]
    today: Task[]
    todo: Task[]
    /** 还没到开始时间的（不进上面三组） */
    upcoming: Task[]
    /** 数量不含刚完成、暂留在列表里的任务 */
    counts: {overdue: number, today: number, todo: number, upcoming: number}
}

/** 未归档且未完成；刚完成、暂留的也算 */
function pending(task: Task, temps: Set<number>): boolean {
    return !task.archived_at && (!task.complete_at || temps.has(task.id))
}

/** 按某个时间升序，没有时间的排最后 */
function sortByTime(list: Task[], field: 'start_at' | 'end_at'): Task[] {
    const at = (task: Task) => task[field] ? dayjs(task[field]).valueOf() : Number.MAX_SAFE_INTEGER
    return list.sort((a, b) => at(a) - at(b))
}

/**
 * 仪表盘的我负责的任务：超期 / 今日到期 / 待完成，未到开始时间的单独归到待开始
 * - 组内按截止时间升序（没有截止时间的排最后），待开始按开始时间升序
 * - temps：刚在仪表盘上勾完成的任务，离开页面前仍留在原分组
 */
function dueGroup(endAt: string | null | undefined, now: Dayjs, endOfDay: Dayjs): 'overdue' | 'today' | 'todo' {
    if (!endAt) {
        return 'todo'
    }
    const due = dayjs(endAt)
    if (!due.isAfter(now)) {
        return 'overdue'
    }
    return due.isAfter(endOfDay) ? 'todo' : 'today'
}

export function classifyDashboard(tasks: Task[], temps: readonly number[], now: Dayjs): DashboardTasks {
    const tempSet = new Set(temps)
    const end = now.endOf('day')
    const result: DashboardTasks = {overdue: [], today: [], todo: [], upcoming: [], counts: {overdue: 0, today: 0, todo: 0, upcoming: 0}}
    for (const task of tasks) {
        if (task.owner !== 1 || !pending(task, tempSet)) {
            continue
        }
        const group = task.start_at && dayjs(task.start_at).isAfter(now) ? 'upcoming' : dueGroup(task.end_at, now, end)
        result[group].push(task)
        if (!task.complete_at || !tempSet.has(task.id)) {
            result.counts[group]++
        }
    }
    sortByTime(result.overdue, 'end_at')
    sortByTime(result.today, 'end_at')
    sortByTime(result.todo, 'end_at')
    sortByTime(result.upcoming, 'start_at')
    return result
}

/** 仪表盘的协助任务（我是协助人、不是负责人），按截止时间排，没有截止时间的在最后 */
export function assistTasks(tasks: Task[], temps: readonly number[]): Task[] {
    const tempSet = new Set(temps)
    return sortByTime(tasks.filter(task => !!task.assist && task.owner === 0 && pending(task, tempSet)), 'end_at')
}

/** 本周（周一 0 点到下周一 0 点）完成的我负责的任务，按完成时间倒序；刚完成、还暂留在原分组的不算 */
export function weekCompleted(tasks: Task[], temps: readonly number[], now: Dayjs): Task[] {
    const tempSet = new Set(temps)
    const start = now.startOf('day').subtract((now.day() + 6) % 7, 'day')
    const next = start.add(7, 'day')
    return tasks
        .filter(task => {
            if (task.archived_at || !task.complete_at || task.owner !== 1 || tempSet.has(task.id)) {
                return false
            }
            const complete = dayjs(task.complete_at)
            return !complete.isBefore(start) && complete.isBefore(next)
        })
        .sort((a, b) => dayjs(b.complete_at).valueOf() - dayjs(a.complete_at).valueOf())
}
