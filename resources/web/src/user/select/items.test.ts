import {describe, expect, it} from 'vitest'
import type {Dialog} from '@/dialog/types'
import {allSelected, canSubmit, flattenDepartments, highlightParts, letterSections, recentRows, splitKeys, toggleAll, toggleKey, userRow, type SelectRules, type UserRow} from './items'

const rules = (patch: Partial<SelectRules> = {}): SelectRules => ({uncancelable: [], disabled: [], max: 0, ...patch})

describe('flattenDepartments', () => {
    it('带上下级部门 ID，默认部门放最后', () => {
        const items = flattenDepartments({
            departments: [
                {id: 1, name: 'A', level: 0, total_count: 5},
                {id: 2, name: 'A1', level: 1, total_count: 3},
                {id: 3, name: 'A1a', level: 2, total_count: 1},
                {id: 4, name: 'B', level: 0, total_count: 2},
            ],
            no_department_count: 4,
            total: 11,
        }, '默认部门')
        expect(items.map(item => item.ids)).toEqual([[1, 2, 3], [2, 3], [3], [4], [0]])
        expect(items.at(-1)).toMatchObject({id: 0, name: '默认部门', count: 4})
    })

    it('没有无部门的人时不加默认部门', () => {
        expect(flattenDepartments({departments: [], no_department_count: 0, total: 0}, '默认部门')).toEqual([])
    })
})

describe('userRow', () => {
    it('副标题：部门 → 职位 → 邮箱', () => {
        expect(userRow({userid: 1, nickname: 'a', department_info: [{id: 1, name: '研发'}, {id: 2, name: '产品'}]}).sub).toBe('研发 · 产品')
        expect(userRow({userid: 1, nickname: 'a', profession: '设计', email: 'a@b.c'}).sub).toBe('设计')
        expect(userRow({userid: 1, nickname: 'a', email: 'a@b.c'}).sub).toBe('a@b.c')
    })
})

describe('recentRows', () => {
    const dialogs: Dialog[] = [
        {id: 1, type: 'user', name: '张三', dialog_user: {userid: 11}, last_at: '2026-01-01 10:00:00'},
        {id: 2, type: 'group', name: '群', people: 3, last_at: '2026-01-02 10:00:00'},
        {id: 3, type: 'user', name: 'AI', bot: 1, email: 'ai-openai@bot.system', dialog_user: {userid: 13}, last_at: '2026-01-03 10:00:00'},
        {id: 4, type: 'user', name: '置顶', dialog_user: {userid: 14}, top_at: '2026-01-01 00:00:00'},
        {id: 5, type: 'user', dialog_user: {userid: 15}},
    ]
    const base = {hideAiBot: false, onlyGroup: false, showBot: false, showDialog: false}

    it('默认只有单聊、不含机器人，置顶在前', () => {
        expect(recentRows(dialogs, base).map(row => row.key)).toEqual([14, 11])
    })

    it('showDialog 带群组，showBot 带机器人，hideAiBot 去掉 AI', () => {
        expect(recentRows(dialogs, {...base, showDialog: true, showBot: true}).map(row => row.key)).toEqual([14, 13, 'd:2', 11])
        expect(recentRows(dialogs, {...base, showDialog: true, showBot: true, hideAiBot: true}).map(row => row.key)).toEqual([14, 'd:2', 11])
    })

    it('onlyGroup 只有群组', () => {
        expect(recentRows(dialogs, {...base, showDialog: true, onlyGroup: true}).map(row => row.key)).toEqual(['d:2'])
    })
})

describe('letterSections', () => {
    it('字母分组，非字母归到最后的 #', () => {
        const row = (key: number, az?: string): UserRow => ({type: 'user', key, name: '', sub: '', az, search: ''})
        const sections = letterSections([row(1, 'A'), row(2, 'A'), row(3), row(4, 'b'), row(5, '1')])
        expect(sections.map(section => [section.title, section.items.map(item => item.key)])).toEqual([['A', [1, 2]], ['B', [4]], ['#', [3, 5]]])
    })
})

describe('highlightParts', () => {
    it('不分大小写切出命中部分', () => {
        expect(highlightParts('Hello World', 'wor')).toEqual(['Hello ', 'Wor', 'ld'])
        expect(highlightParts('Hello', 'x')).toEqual(['Hello'])
        expect(highlightParts('Hello', '')).toEqual(['Hello'])
    })
})

describe('toggleKey', () => {
    it('选中、取消', () => {
        expect(toggleKey([1], 2, rules()).selects).toEqual([1, 2])
        expect(toggleKey([1, 2], 1, rules()).selects).toEqual([2])
    })

    it('不可取消、禁选、单选、上限', () => {
        expect(toggleKey([1], 1, rules({uncancelable: [1]}))).toEqual({selects: [1], warning: 'uncancelable'})
        expect(toggleKey([], 1, rules({disabled: [1]}))).toEqual({selects: []})
        expect(toggleKey([1], 2, rules({max: 1}))).toEqual({selects: [2]})
        expect(toggleKey([1, 2], 3, rules({max: 2}))).toEqual({selects: [1, 2], warning: 'max'})
    })
})

describe('toggleAll', () => {
    it('补齐时跳过禁选，全选中时取消但留下不可取消的', () => {
        expect(toggleAll([1], [1, 2, 3], rules({disabled: [3]})).selects).toEqual([1, 2])
        expect(toggleAll([1, 2, 9], [1, 2], rules({uncancelable: [1]})).selects).toEqual([1, 9])
    })

    it('超过上限只加到上限', () => {
        expect(toggleAll([9], [1, 2, 3], rules({max: 3}))).toEqual({selects: [9, 1, 2], warning: 'max'})
    })

    it('allSelected 不算禁选项，空列表不算全选', () => {
        expect(allSelected([1], [1, 2], {disabled: [2]})).toBe(true)
        expect(allSelected([], [], {disabled: []})).toBe(false)
    })
})

describe('canSubmit / splitKeys', () => {
    it('只有不可取消的项时不能确定', () => {
        expect(canSubmit([1], [1], [1])).toBe(false)
        expect(canSubmit([1], [1, 2], [1])).toBe(true)
        expect(canSubmit([], [], [])).toBe(false)
    })

    it('拆成成员和会话', () => {
        expect(splitKeys([1, 'd:5', 2])).toEqual({userids: [1, 2], dialogids: [5]})
    })
})
