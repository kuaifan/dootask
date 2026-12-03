import {describe, expect, it} from 'vitest'
import {highPriority, memberBarWidth, percent1, priorityItems, scopeLabels, teamSummary, weekDiffText} from './team-rules'

describe('teamSummary', () => {
    it('超期优先，带人数；其次本周完成；都没有时为空', () => {
        expect(teamSummary({overdue: 3, overdue_owner_count: 2})).toBe('团队有 3 项已超期，涉及 2 人')
        expect(teamSummary({overdue: 3})).toBe('团队有 3 项已超期')
        expect(teamSummary({week_completed: 5})).toBe('团队本周已完成 5 项')
        expect(teamSummary({})).toBe('')
    })
})

describe('weekDiffText', () => {
    it('较上周增减或持平；两周都为 0 时为空', () => {
        expect(weekDiffText({week_completed: 5, last_week_completed: 3})).toBe('较上周 +2')
        expect(weekDiffText({week_completed: 1, last_week_completed: 3})).toBe('较上周 -2')
        expect(weekDiffText({week_completed: 2, last_week_completed: 2})).toBe('与上周持平')
        expect(weekDiffText({})).toBe('')
    })
})

describe('scopeLabels', () => {
    const departments = [{id: 1, name: '研发'}, {id: 2, name: '产品'}, {id: 3, name: '运营'}]

    it('全选多个部门：切换器显示部门总览，菜单显示全部部门', () => {
        expect(scopeLabels(departments, [1, 2, 3])).toEqual({label: '部门总览', menuLabel: '全部部门'})
        expect(scopeLabels(departments, [])).toEqual({label: '部门总览', menuLabel: '全部部门'})
    })

    it('只有一个可管理部门时显示部门名', () => {
        expect(scopeLabels([{id: 1, name: '研发'}], [1])).toEqual({label: '研发', menuLabel: '研发'})
    })

    it('选一个显示部门名，多选显示首个 +N', () => {
        expect(scopeLabels(departments, [2]).label).toBe('产品')
        expect(scopeLabels(departments, [1, 3])).toEqual({label: '研发 +1', menuLabel: '研发 +1'})
    })
})

describe('分布换算', () => {
    it('成员横条最短 4%', () => {
        expect(memberBarWidth(10, 10)).toBe('100%')
        expect(memberBarWidth(0, 10)).toBe('4%')
        expect(memberBarWidth(0, 0)).toBe('4%')
    })

    it('百分比保留一位小数，总数为 0 时为 0', () => {
        expect(percent1(1, 3)).toBe(33.3)
        expect(percent1(1, 0)).toBe(0)
    })

    it('优先级只留数量大于 0 的，空名称显示未设置', () => {
        const items = priorityItems([
            {level: 1, name: '紧急', color: 'red', num: 2},
            {level: 2, name: '重要', color: 'green', num: 0},
            {level: -1, name: '', color: 'grey', num: 2},
        ], 4)
        expect(items.map(item => [item.name, item.percent])).toEqual([['紧急', 50], ['未设置', 50]])
    })

    it('高优先级取前两档系统优先级', () => {
        expect(highPriority([
            {level: 1, name: '紧急', color: '', num: 2},
            {level: 2, name: '重要', color: '', num: 3},
            {level: 3, name: '普通', color: '', num: 9},
            {level: -1, name: '', color: '', num: 1},
        ])).toEqual({label: '紧急 / 重要', num: 5})
        expect(highPriority([])).toEqual({label: '高优先级', num: 0})
    })
})
