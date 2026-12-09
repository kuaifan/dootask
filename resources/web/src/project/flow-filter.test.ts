/* eslint-disable local/no-hardcoded-color -- 测的就是自定义色值 */
import {describe, expect, it} from 'vitest'
import type {Task} from '@/task/types'
import {buildFilterGroups, clearFilterGroup, emptyFlowFilter, filterTrigger, flowFilterCount, matchesFlowFilter, searchGroup, toggleFilter, UNPLANNED, type FilterSource, type ProjectFlow} from './flow-filter'
import type {ProjectField} from './fields/types'

function task(patch: Partial<Task> & {id: number}): Task {
    return {parent_id: 0, project_id: 1, column_id: 1, name: `任务${patch.id}`, ...patch}
}

const tasks = [
    task({id: 1, start_at: '2026-01-01', flow_item_id: 11, task_tag: [{name: 'A', color: 'red'}], task_user: [{userid: 7, owner: 1}]}),
    task({id: 2, flow_item_id: 12, task_tag: [{name: 'B'}], task_user: [{userid: 8, owner: 1}, {userid: 7, owner: 0}]}),
    task({id: 3, start_at: '2026-01-01', flow_item_id: 12, complete_at: '2026-01-02', task_user: [{userid: 7, owner: 1}]}),
]

const flows: ProjectFlow[] = [{id: 1, name: '默认', project_flow_item: [
    {id: 11, name: '待处理', status: 'start'},
    {id: 12, name: '已完成', status: 'end', color: '#123456'},
]}]

function source(patch: Partial<FilterSource> = {}): FilterSource {
    return {flows, tasks, members: [8, 7, 9], nickname: id => `用户${id}`, selected: emptyFlowFilter(), completedTask: false, myId: 7, ...patch}
}

describe('matchesFlowFilter', () => {
    it('同组为或、跨组为且', () => {
        const filter = {flows: [11, 12], tags: ['A'], users: []}
        expect(tasks.filter(item => matchesFlowFilter(item, filter)).map(({id}) => id)).toEqual([1])
    })

    it('未计划匹配没有开始时间的任务', () => {
        expect(tasks.filter(item => matchesFlowFilter(item, {...emptyFlowFilter(), flows: [UNPLANNED]})).map(({id}) => id)).toEqual([2])
    })

    it('负责人只认 owner', () => {
        expect(tasks.filter(item => matchesFlowFilter(item, {...emptyFlowFilter(), users: [7]})).map(({id}) => id)).toEqual([1, 3])
    })
})

describe('buildFilterGroups', () => {
    it('状态、标签、负责人分组和计数', () => {
        const groups = buildFilterGroups(source())
        expect(groups.map(({key}) => key)).toEqual(['flows', 'tags', 'users'])
        expect(groups[0]!.sections[0]!.items[0]).toMatchObject({value: UNPLANNED, count: 1})
        expect(groups[0]!.sections[1]!.items.map(({count, tone}) => [count, tone])).toEqual([[1, 'var(--color-status-start)'], [2, '#123456']])
        expect(groups[1]!.sections[0]!.items.map(({value, count, dot}) => [value, count, dot])).toEqual([['A', 1, 'red'], ['B', 1, '']])
    })

    it('负责人：我排第一，没任务的不列，不显示已完成时不计已完成', () => {
        const users = buildFilterGroups(source()).find(({key}) => key === 'users')!.sections[0]!.items
        expect(users.map(({userid, count}) => [userid, count])).toEqual([[7, 1], [8, 1]])
        const withCompleted = buildFilterGroups(source({completedTask: true, selected: {...emptyFlowFilter(), users: [9]}}))
        expect(withCompleted.find(({key}) => key === 'users')!.sections[0]!.items.map(({userid, count}) => [userid, count])).toEqual([[7, 2], [8, 1], [9, 0]])
    })

    it('多个工作流时小节带工作流名', () => {
        const groups = buildFilterGroups(source({flows: [...flows, {id: 2, name: '第二', project_flow_item: []}]}))
        expect(groups[0]!.sections.map(({title}) => title)).toEqual(['', '默认', '第二'])
    })

    it('负责人超过 10 人可搜索', () => {
        const many = Array.from({length: 11}, (_, index) => index + 100)
        const manyTasks = many.map(userid => task({id: userid, task_user: [{userid, owner: 1}]}))
        const group = buildFilterGroups(source({tasks: manyTasks, members: many})).find(({key}) => key === 'users')!
        expect(group.searchable).toBe(true)
        expect(searchGroup(group, '用户105')[0]!.items.map(({userid}) => userid)).toEqual([105])
        expect(searchGroup(group, '没有')).toEqual([])
    })
})

describe('filterTrigger', () => {
    it('未筛选、单项、多项', () => {
        const groups = buildFilterGroups(source())
        expect(filterTrigger(groups, emptyFlowFilter(), tasks)).toEqual({title: '全部 (3)', active: false})
        expect(filterTrigger(groups, {...emptyFlowFilter(), flows: [12]}, tasks)).toMatchObject({title: '已完成 (2)', active: false, status: 'end', tone: '#123456'})
        expect(filterTrigger(groups, {...emptyFlowFilter(), tags: ['A']}, tasks)).toEqual({title: 'A (1)', active: true, dot: 'red'})
        expect(filterTrigger(groups, {flows: [11, 12], tags: ['A'], users: []}, tasks)).toEqual({title: '状态·2 / 标签·1 (1)', active: true})
    })
})

describe('toggleFilter', () => {
    it('勾选、取消', () => {
        const filter = toggleFilter(emptyFlowFilter(), 'flows', 11, true)
        expect(filter.flows).toEqual([11])
        expect(flowFilterCount(toggleFilter(filter, 'flows', 11, false))).toBe(0)
    })

    it('支持自定义字段分组筛选与清除', () => {
        const field: ProjectField = {
            id: 50,
            project_id: 1,
            scope: 'project',
            name: '需求类型',
            type: 'select',
            config: {options: [{id: 'bug', label: '缺陷', color: '#ff0000'}, {id: 'feat', label: '需求'}]},
            default_value: null,
            is_required: false,
            show_in_card: false,
            show_in_table: true,
            sort: 1,
            userid: 1,
            enabled: true,
            readonly: false,
        }
        const cfTasks = [
            task({id: 10, custom_fields: {50: 'bug'}}),
            task({id: 11, custom_fields: {50: 'feat'}}),
        ]
        const groups = buildFilterGroups(source({tasks: cfTasks, fields: [field]}))
        const cfGroup = groups.find(g => g.key === 'cf_50')
        expect(cfGroup?.title).toBe('需求类型')
        expect(cfGroup?.sections[0]?.items.map(i => [i.value, i.count])).toEqual([['bug', 1], ['feat', 1]])

        const picked = toggleFilter(emptyFlowFilter(), 'cf_50', 'bug', true)
        expect(flowFilterCount(picked)).toBe(1)
        expect(cfTasks.filter(item => matchesFlowFilter(item, picked, [field])).map(item => item.id)).toEqual([10])
        expect(filterTrigger(groups, picked, cfTasks, [field])).toMatchObject({title: '缺陷 (1)', active: true, dot: '#ff0000'})
        expect(flowFilterCount(clearFilterGroup(picked, 'cf_50'))).toBe(0)
    })
})
