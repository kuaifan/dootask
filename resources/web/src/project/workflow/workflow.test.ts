/* eslint-disable local/no-hardcoded-color -- 测的就是默认的已取消颜色 */
import {describe, expect, it} from 'vitest'
import {addState, defaultWorkflow, flowRules, removeState, snapshot, sortTurns} from './workflow'

describe('defaultWorkflow', () => {
    it('五个状态彼此都能互转', () => {
        const flow = defaultWorkflow(-100)
        expect(flow.project_flow_item.map(item => item.status)).toEqual(['start', 'progress', 'test', 'end', 'end'])
        expect(flow.project_flow_item.every(item => item.turns.length === 5)).toBe(true)
        expect(flow.project_flow_item[4]!.color).toBe('#999999')
    })

    it('各状态的 turns 互不共用', () => {
        const [a, b] = defaultWorkflow(-1).project_flow_item
        a!.turns.push(1)
        expect(b!.turns).toHaveLength(5)
    })
})

describe('addState / removeState', () => {
    it('新状态是结束状态，与已有状态双向可转', () => {
        const items = defaultWorkflow(-1).project_flow_item
        addState(items, 'X', -500)
        const added = items.at(-1)!
        expect(added).toMatchObject({id: -500, name: 'X', status: 'end', userids: [], usertype: 'add', userlimit: 0, columnid: 0})
        expect(added.turns).toEqual([-10, -11, -12, -13, -14, -500])
        expect(items.slice(0, 5).every(item => item.turns.includes(-500))).toBe(true)
    })

    it('删除状态时别的状态也不再转到它', () => {
        const items = defaultWorkflow(-1).project_flow_item
        removeState(items, -12)
        expect(items.map(item => item.id)).toEqual([-10, -11, -13, -14])
        expect(items.some(item => item.turns.includes(-12))).toBe(false)
    })
})

it('sortTurns 按数值升序且不改原数组', () => {
    const turns = [3, -1, 10, 2]
    expect(sortTurns(turns)).toEqual([-1, 2, 3, 10])
    expect(turns).toEqual([3, -1, 10, 2])
})

it('snapshot 能看出改动', () => {
    const items = defaultWorkflow(-1).project_flow_item
    const before = snapshot(items)
    items[0]!.name = 'Y'
    expect(snapshot(items)).not.toBe(before)
})

describe('flowRules', () => {
    it('按状态依次列出负责人、限制、关联列表规则，忽略不存在的列表', () => {
        const items = defaultWorkflow(-1).project_flow_item
        Object.assign(items[0]!, {userids: [1], userlimit: 1, columnid: 9})
        Object.assign(items[1]!, {columnid: 404})
        Object.assign(items[2]!, {userlimit: 1})
        const rules = flowRules(items, new Map([[9, '已完成列']]))
        expect(rules.map(rule => [rule.type, rule.state.id])).toEqual([['owner', -10], ['limit', -10], ['column', -10], ['limit', -12]])
        expect(rules[2]).toMatchObject({column: '已完成列'})
    })
})
