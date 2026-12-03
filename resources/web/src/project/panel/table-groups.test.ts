import {describe, expect, it} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import type {Task} from '@/task/types'
import {compareTasks, normalizeTableGroups, TABLE_GROUPS, tableGroupTasks, toggleTableGroup, weekRanges, type TableGroupInput, type TableGroupKey} from './table-groups'

function task(fields: Partial<Task> & {id: number}): Task {
    return {parent_id: 0, project_id: 1, column_id: 1, name: `任务${fields.id}`, ...fields}
}

const group = (key: TableGroupKey) => TABLE_GROUPS.find(item => item.key === key)!
// 2026-11-18 是周三
const now = dayjs('2026-11-18 10:00:00')

function input(tasks: Task[], patch: Partial<TableGroupInput> = {}): TableGroupInput {
    return {tasks, userId: 7, completedTask: false, completeTemps: [], matches: () => true, now, sort: {field: 'end_at', type: 'desc'}, ...patch}
}

const ids = (list: Task[]) => list.map(({id}) => id)

describe('分组选择', () => {
    it('按定义顺序整理，没选时用默认分组', () => {
        expect(normalizeTableGroups(['overdue', 'my', 'nope'])).toEqual(['my', 'overdue'])
        expect(normalizeTableGroups([])).toEqual(['my', 'help', 'undone'])
        expect(normalizeTableGroups(undefined)).toEqual(['my', 'help', 'undone'])
    })

    it('勾选按定义顺序插入，取消最后一个时不变', () => {
        expect(toggleTableGroup(['my', 'overdue'], 'completed', true)).toEqual(['my', 'completed', 'overdue'])
        expect(toggleTableGroup(['my', 'overdue'], 'my', false)).toEqual(['overdue'])
        expect(toggleTableGroup(['my'], 'my', false)).toBeNull()
    })
})

describe('weekRanges', () => {
    it('周一 0 点起算，周日也算本周', () => {
        const [thisWeek, nextWeek] = weekRanges(now)
        expect(dayjs(thisWeek.start).format('YYYY-MM-DD HH:mm')).toBe('2026-11-16 00:00')
        expect(dayjs(thisWeek.end).format('YYYY-MM-DD')).toBe('2026-11-23')
        expect(dayjs(nextWeek.end).format('YYYY-MM-DD')).toBe('2026-11-30')
        expect(dayjs(weekRanges(dayjs('2026-11-22 23:00')).at(0)!.start).format('YYYY-MM-DD')).toBe('2026-11-16')
    })
})

describe('tableGroupTasks', () => {
    it('我的任务含子任务，默认不含已完成，刚完成的仍留着', () => {
        const tasks = [
            task({id: 1, owner: 1}),
            task({id: 2, owner: 1, parent_id: 1}),
            task({id: 3, owner: 1, complete_at: '2026-11-17 10:00:00'}),
            task({id: 4, owner: 1, complete_at: '2026-11-17 10:00:00'}),
            task({id: 5, owner: 0}),
        ]
        expect(ids(tableGroupTasks(group('my'), input(tasks, {completeTemps: [4]})))).toEqual([1, 2, 4])
        expect(ids(tableGroupTasks(group('my'), input(tasks, {completedTask: true, completeTemps: [4]})))).toEqual([1, 2, 3, 4])
    })

    it('协助的任务：主任务里我是协助人', () => {
        const tasks = [
            task({id: 1, task_user: [{userid: 7, owner: 0}]}),
            task({id: 2, task_user: [{userid: 7, owner: 1}]}),
            task({id: 3, parent_id: 1, task_user: [{userid: 7, owner: 0}]}),
        ]
        expect(ids(tableGroupTasks(group('help'), input(tasks)))).toEqual([1])
    })

    it('已完成按完成时间倒序，未完成只要主任务', () => {
        const tasks = [
            task({id: 1, complete_at: '2026-11-10 10:00:00'}),
            task({id: 2, complete_at: '2026-11-12 10:00:00'}),
            task({id: 3}),
            task({id: 4, parent_id: 3}),
        ]
        expect(ids(tableGroupTasks(group('completed'), input(tasks)))).toEqual([2, 1])
        expect(ids(tableGroupTasks(group('undone'), input(tasks)))).toEqual([3])
    })

    it('到期、排期、逾期、未排期', () => {
        const tasks = [
            task({id: 1, start_at: '2026-11-01 00:00:00', end_at: '2026-11-20 18:00:00'}),
            task({id: 2, start_at: '2026-11-24 00:00:00', end_at: '2026-11-25 18:00:00'}),
            task({id: 3, start_at: '2026-11-10 00:00:00', end_at: '2026-11-17 18:00:00'}),
            task({id: 4}),
            task({id: 5, start_at: '2026-11-01 00:00:00', end_at: '2026-12-31 18:00:00'}),
        ]
        expect(ids(tableGroupTasks(group('dueThisWeek'), input(tasks)))).toEqual([3, 1])
        expect(ids(tableGroupTasks(group('dueNextWeek'), input(tasks)))).toEqual([2])
        expect(ids(tableGroupTasks(group('plannedThisWeek'), input(tasks)))).toEqual([3, 1, 5])
        expect(ids(tableGroupTasks(group('plannedNextWeek'), input(tasks)))).toEqual([2, 5])
        expect(ids(tableGroupTasks(group('overdue'), input(tasks)))).toEqual([3])
        expect(ids(tableGroupTasks(group('unscheduled'), input(tasks)))).toEqual([4])
    })

    it('筛选和搜索对所有分组生效', () => {
        const tasks = [task({id: 1}), task({id: 2})]
        expect(ids(tableGroupTasks(group('undone'), input(tasks, {matches: item => item.id === 2})))).toEqual([2])
    })
})

describe('compareTasks', () => {
    const list = [
        task({id: 1, p_level: 2, end_at: '2026-11-20 10:00:00'}),
        task({id: 2, p_level: 1}),
        task({id: 3, p_level: 3, end_at: '2026-11-19 10:00:00'}),
        task({id: 4, p_level: 1, end_at: '2026-11-20 10:00:00'}),
    ]

    it('按到期时间：早的在前，相同比优先级，没有的最后；asc 反过来', () => {
        expect(ids([...list].sort(compareTasks({field: 'end_at', type: 'desc'})))).toEqual([3, 4, 1, 2])
        expect(ids([...list].sort(compareTasks({field: 'end_at', type: 'asc'})))).toEqual([2, 1, 4, 3])
    })

    it('按优先级', () => {
        expect(ids([...list].sort(compareTasks({field: 'level', type: 'desc'})))).toEqual([2, 4, 1, 3])
    })
})
