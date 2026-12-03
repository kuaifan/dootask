import {describe, expect, it} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import {assistTasks, classifyDashboard, dueFlags, mergeSubTasks, normalizeFlow, parseFlowName, weekCompleted} from './rules'
import type {Task} from './types'

function task(fields: Partial<Task> & {id: number}): Task {
    return {parent_id: 0, project_id: 1, column_id: 1, name: `任务${fields.id}`, ...fields}
}

describe('parseFlowName', () => {
    it('拆开 status|name|color', () => {
        expect(parseFlowName('progress|进行中|green')).toEqual({status: 'progress', name: '进行中', color: 'green'})
        expect(parseFlowName('end|已完成')).toEqual({status: 'end', name: '已完成', color: ''})
    })

    it('已经拆过的、空的返回 null', () => {
        expect(parseFlowName('进行中')).toBeNull()
        expect(parseFlowName(null)).toBeNull()
        expect(parseFlowName('')).toBeNull()
    })

    it('normalizeFlow 只改带 | 的补丁', () => {
        expect(normalizeFlow({id: 1, flow_item_name: 'start|待处理|gray'})).toEqual({
            id: 1, flow_item_name: '待处理', flow_item_status: 'start', flow_item_color: 'gray',
        })
        const patch = {id: 1, flow_item_name: '待处理'}
        expect(normalizeFlow(patch)).toBe(patch)
    })
})

describe('mergeSubTasks', () => {
    it('主任务在列表里时子任务挂到 sub_my，不单独显示', () => {
        const list = [task({id: 1}), task({id: 2, parent_id: 1}), task({id: 3})]
        const result = mergeSubTasks(list, () => undefined)
        expect(result.map(({id}) => id)).toEqual([1, 3])
        expect(result[0]!.sub_my.map(({id}) => id)).toEqual([2])
        expect(result[0]!.sub_top).toBe(false)
    })

    it('单独显示的子任务借用主任务的字段，标题、时间、状态用自己的', () => {
        const parent = task({id: 1, column_id: 9, p_level: 2, name: '主任务', end_at: '2026-01-01 00:00:00'})
        const child = task({id: 2, parent_id: 1, name: '子任务', end_at: '2026-02-01 00:00:00', flow_item_name: '进行中'})
        const [item] = mergeSubTasks([child], id => id === 1 ? parent : undefined)
        expect(item).toMatchObject({
            id: 2, parent_id: 1, name: '子任务', column_id: 9, p_level: 2,
            end_at: '2026-02-01 00:00:00', flow_item_name: '进行中', sub_top: true, sub_my: [],
        })
    })

    it('找不到主任务时原样单独显示', () => {
        const [item] = mergeSubTasks([task({id: 2, parent_id: 1, column_id: 5})], () => undefined)
        expect(item).toMatchObject({id: 2, column_id: 5, sub_top: true, sub_my: []})
    })
})

describe('dueFlags', () => {
    const now = dayjs('2026-11-16 10:00:00')

    it('今天到期标 today，过了截止时间标 overdue', () => {
        const patches = dueFlags([
            task({id: 1, end_at: '2026-11-16 18:00:00'}),
            task({id: 2, end_at: '2026-11-16 09:00:00'}),
            task({id: 3, end_at: '2026-11-15 09:00:00', today: true}),
            task({id: 4, end_at: '2026-11-20 09:00:00'}),
            task({id: 5}),
        ], now)
        expect(patches).toEqual([
            {id: 1, today: true},
            {id: 2, today: true, overdue: true},
            {id: 3, overdue: true},
        ])
    })

    it('已经标过的不重复', () => {
        expect(dueFlags([task({id: 1, end_at: '2026-11-16 09:00:00', today: true, overdue: true})], now)).toEqual([])
    })
})

describe('classifyDashboard', () => {
    const now = dayjs('2026-11-16 10:00:00')

    it('我负责的未完成任务分超期 / 今日 / 待办，未开始、归档、不是我负责的不算', () => {
        const result = classifyDashboard([
            task({id: 1, owner: 1, end_at: '2026-11-16 09:00:00'}),
            task({id: 2, owner: 1, end_at: '2026-11-16 20:00:00'}),
            task({id: 3, owner: 1, end_at: '2026-11-18 20:00:00'}),
            task({id: 4, owner: 1}),
            task({id: 5, owner: 1, start_at: '2026-11-17 00:00:00'}),
            task({id: 6, owner: 1, archived_at: '2026-11-01 00:00:00'}),
            task({id: 7, owner: 0, end_at: '2026-11-16 09:00:00'}),
            task({id: 8, owner: 1, complete_at: '2026-11-16 08:00:00'}),
        ], [], now)
        expect(result.overdue.map(({id}) => id)).toEqual([1])
        expect(result.today.map(({id}) => id)).toEqual([2])
        expect(result.todo.map(({id}) => id)).toEqual([3, 4])
        expect(result.upcoming.map(({id}) => id)).toEqual([5])
        expect(result.counts).toEqual({overdue: 1, today: 1, todo: 2, upcoming: 1})
    })

    it('组内按截止时间升序、没有截止时间的在最后；待开始按开始时间升序', () => {
        const result = classifyDashboard([
            task({id: 1, owner: 1}),
            task({id: 2, owner: 1, end_at: '2026-11-20 00:00:00'}),
            task({id: 3, owner: 1, end_at: '2026-11-18 00:00:00'}),
            task({id: 4, owner: 1, start_at: '2026-11-19 00:00:00'}),
            task({id: 5, owner: 1, start_at: '2026-11-17 00:00:00'}),
        ], [], now)
        expect(result.todo.map(({id}) => id)).toEqual([3, 2, 1])
        expect(result.upcoming.map(({id}) => id)).toEqual([5, 4])
    })

    it('刚完成暂留的任务仍在列表里，但不计数', () => {
        const result = classifyDashboard([
            task({id: 1, owner: 1, end_at: '2026-11-16 09:00:00', complete_at: '2026-11-16 09:30:00'}),
        ], [1], now)
        expect(result.overdue.map(({id}) => id)).toEqual([1])
        expect(result.counts.overdue).toBe(0)
    })
})

describe('assistTasks', () => {
    it('我协助的未完成任务，按截止时间排，没有截止时间的在最后', () => {
        const result = assistTasks([
            task({id: 1, assist: 1, owner: 0}),
            task({id: 2, assist: 1, owner: 0, end_at: '2026-11-20 00:00:00'}),
            task({id: 3, assist: 1, owner: 0, end_at: '2026-11-18 00:00:00'}),
            task({id: 4, assist: 1, owner: 1, end_at: '2026-11-18 00:00:00'}),
            task({id: 5, assist: 1, owner: 0, complete_at: '2026-11-15 00:00:00'}),
        ], [])
        expect(result.map(({id}) => id)).toEqual([3, 2, 1])
    })
})

describe('weekCompleted', () => {
    it('本周一到下周一之间完成的我负责的任务，完成时间倒序，暂留的不算', () => {
        const now = dayjs('2026-11-18 10:00:00')
        const result = weekCompleted([
            task({id: 1, owner: 1, complete_at: '2026-11-16 00:00:00'}),
            task({id: 2, owner: 1, complete_at: '2026-11-17 09:00:00'}),
            task({id: 3, owner: 1, complete_at: '2026-11-15 23:59:59'}),
            task({id: 4, owner: 0, complete_at: '2026-11-17 09:00:00'}),
            task({id: 5, owner: 1, complete_at: '2026-11-17 10:00:00'}),
            task({id: 6, owner: 1, complete_at: '2026-11-17 10:00:00', archived_at: '2026-11-17 11:00:00'}),
        ], [5], now)
        expect(result.map(({id}) => id)).toEqual([2, 1])
    })

    it('周日算本周（周一开始）', () => {
        const result = weekCompleted([task({id: 1, owner: 1, complete_at: '2026-11-16 08:00:00'})], [], dayjs('2026-11-22 20:00:00'))
        expect(result.map(({id}) => id)).toEqual([1])
    })
})
