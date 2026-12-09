/**
 * 表格版面的任务分组：我的任务、协助的任务、未完成、已完成，以及本周 / 下周到期、本周 / 下周排期、已逾期、未排期
 * - 显示哪些分组存在项目偏好的 tableGroups，至少保留一个；每个分组单独记展开状态
 * - 一周从周一开始（不随语言变）；到期看结束时间落在这周，排期看起止时间和这周有交集
 * - 排序：按优先级，或按到期时间（相同时比优先级、没有到期时间的排最后）；已完成分组按完成时间倒序
 */
import {dayjs, type Dayjs} from '@/utils/dayjs'
import type {Task} from '@/task/types'
import {compareCustomFieldValues} from '../fields/format'
import type {ProjectField} from '../fields/types'

export type TableGroupKey = 'my' | 'help' | 'undone' | 'completed'
    | 'dueThisWeek' | 'dueNextWeek' | 'plannedThisWeek' | 'plannedNextWeek' | 'overdue' | 'unscheduled'

export type TableGroupExpandKey = 'showMy' | 'showHelp' | 'showUndone' | 'showCompleted'
    | 'showDueThisWeek' | 'showDueNextWeek' | 'showPlannedThisWeek' | 'showPlannedNextWeek' | 'showOverdue' | 'showUnscheduled'

type TimeKind = 'due' | 'planned' | 'overdue' | 'unscheduled'

export interface TableGroup {
    key: TableGroupKey
    /** 标题（显示时翻译） */
    title: string
    expandKey: TableGroupExpandKey
    /** 没选过分组时默认显示 */
    defaultVisible?: boolean
    kind?: TimeKind
    /** 0 本周、1 下周 */
    week?: 0 | 1
}

export const TABLE_GROUPS: readonly TableGroup[] = [
    {key: 'my', title: '我的任务', expandKey: 'showMy', defaultVisible: true},
    {key: 'help', title: '协助的任务', expandKey: 'showHelp', defaultVisible: true},
    {key: 'undone', title: '未完成任务', expandKey: 'showUndone', defaultVisible: true},
    {key: 'completed', title: '已完成任务', expandKey: 'showCompleted'},
    {key: 'dueThisWeek', title: '本周到期', expandKey: 'showDueThisWeek', kind: 'due', week: 0},
    {key: 'dueNextWeek', title: '下周到期', expandKey: 'showDueNextWeek', kind: 'due', week: 1},
    {key: 'plannedThisWeek', title: '本周排期', expandKey: 'showPlannedThisWeek', kind: 'planned', week: 0},
    {key: 'plannedNextWeek', title: '下周排期', expandKey: 'showPlannedNextWeek', kind: 'planned', week: 1},
    {key: 'overdue', title: '已逾期', expandKey: 'showOverdue', kind: 'overdue'},
    {key: 'unscheduled', title: '未排期', expandKey: 'showUnscheduled', kind: 'unscheduled'},
]

/** 按定义顺序整理已选分组，一个都没有时用默认分组 */
export function normalizeTableGroups(value: readonly string[] | undefined): TableGroupKey[] {
    const selected = TABLE_GROUPS.filter(group => value?.includes(group.key)).map(group => group.key)
    return selected.length > 0 ? selected : TABLE_GROUPS.filter(group => group.defaultVisible).map(group => group.key)
}

/** 勾选 / 取消一个分组后的已选分组；取消最后一个时不变（返回 null） */
export function toggleTableGroup(selected: readonly TableGroupKey[], key: TableGroupKey, visible: boolean): TableGroupKey[] | null {
    if (visible) {
        return TABLE_GROUPS.filter(group => group.key === key || selected.includes(group.key)).map(group => group.key)
    }
    const next = selected.filter(item => item !== key)
    return next.length > 0 ? next : null
}

interface WeekRange {
    start: number
    end: number
}

/** 本周、下周（周一 0 点起，左闭右开） */
export function weekRanges(now: Dayjs): [WeekRange, WeekRange] {
    const monday = now.startOf('day').subtract((now.day() + 6) % 7, 'day')
    const range = (week: number) => ({start: monday.add(week * 7, 'day').valueOf(), end: monday.add((week + 1) * 7, 'day').valueOf()})
    return [range(0), range(1)]
}

const time = (value: string | null | undefined) => value ? dayjs(value).valueOf() : NaN

function matchesTime(task: Task, group: TableGroup, ranges: [WeekRange, WeekRange], now: number): boolean {
    const start = time(task.start_at)
    const end = time(task.end_at)
    switch (group.kind) {
        case 'unscheduled':
            return !task.complete_at && (!task.start_at || !task.end_at)
        case 'overdue':
            return !task.complete_at && end < now
        case 'due': {
            const range = ranges[group.week ?? 0]
            return end >= range.start && end < range.end
        }
        case 'planned': {
            const range = ranges[group.week ?? 0]
            return start <= end && start < range.end && end >= range.start
        }
        default:
            return false
    }
}

export type TableSortField = 'level' | 'end_at' | `cf:${number}`

export interface TableSort {
    field: TableSortField
    type: 'asc' | 'desc'
}

const NO_END = dayjs('2099-12-31 23:59:59').valueOf()

/** 表格排序（内置字段同旧版；自定义字段按类型排序且空值沉底） */
export function compareTasks(sort: TableSort, customFields: readonly ProjectField[] = []): (a: Task, b: Task) => number {
    if (sort.field.startsWith('cf:')) {
        const fieldId = Number(sort.field.slice(3))
        const field = customFields.find(item => item.id === fieldId)
        if (field) {
            return (a, b) => {
                const diff = compareCustomFieldValues(field, a, b, sort.type)
                return diff !== 0 ? diff : (a.p_level ?? 0) - (b.p_level ?? 0)
            }
        }
    }
    return (a, b) => {
        if (sort.type === 'asc') {
            [a, b] = [b, a]
        }
        if (sort.field === 'level' || a.end_at === b.end_at) {
            return (a.p_level ?? 0) - (b.p_level ?? 0)
        }
        return (a.end_at ? time(a.end_at) : NO_END) - (b.end_at ? time(b.end_at) : NO_END)
    }
}

export interface TableGroupInput {
    /** 项目的全部任务（不含归档） */
    tasks: Task[]
    userId: number
    /** 显示已完成 */
    completedTask: boolean
    /** 刚勾完成、仍留在原位的任务 */
    completeTemps: number[]
    /** 工作流筛选和搜索 */
    matches: (task: Task) => boolean
    now: Dayjs
    sort: TableSort
    /** 当前项目展示的自定义字段定义（按自定义字段排序时用） */
    customFields?: ProjectField[]
}

/** 一个分组的任务（已排序） */
export function tableGroupTasks(group: TableGroup, input: TableGroupInput): Task[] {
    const {tasks, userId, completedTask, completeTemps, matches, sort, customFields = []} = input
    const shown = (task: Task) => completedTask || !task.complete_at || completeTemps.includes(task.id)
    let list: Task[]
    switch (group.key) {
        case 'my':
            list = tasks.filter(task => task.owner === 1 && shown(task) && matches(task))
            break
        case 'help':
            list = tasks.filter(task => task.parent_id === 0 && shown(task) && matches(task)
                && !!task.task_user?.some(item => item.userid === userId && item.owner === 0))
            break
        case 'undone':
            list = tasks.filter(task => task.parent_id === 0 && !task.complete_at && matches(task))
            break
        case 'completed': {
            const done = tasks.filter(task => task.parent_id === 0 && !!task.complete_at && matches(task))
            return sort.field.startsWith('cf:')
                ? done.sort(compareTasks(sort, customFields))
                : done.sort((a, b) => time(b.complete_at) - time(a.complete_at))
        }
        default: {
            const ranges = weekRanges(input.now)
            const now = input.now.valueOf()
            list = tasks.filter(task => task.parent_id === 0 && (completedTask || !task.complete_at) && matches(task)
                && matchesTime(task, group, ranges, now))
        }
    }
    return list.sort(compareTasks(sort, customFields))
}
