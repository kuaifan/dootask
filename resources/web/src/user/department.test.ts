import {describe, expect, it} from 'vitest'
import {departmentTree, missingParents, withParents} from './department'

const list = [
    {id: 1, name: '总部', parent_id: 0},
    {id: 2, name: '研发', parent_id: 1},
    {id: 3, name: '销售', parent_id: 0},
    {id: 4, name: '前端', parent_id: 2},
]

describe('departmentTree', () => {
    it('按树形顺序展开，带层级和"上级 - 下级"', () => {
        expect(departmentTree(list).map(({id, depth, label}) => [id, depth, label])).toEqual([
            [1, 0, '总部'],
            [2, 1, '总部 - 研发'],
            [4, 2, '总部 - 研发 - 前端'],
            [3, 0, '销售'],
        ])
    })

    it('保留原有字段', () => {
        const tree = departmentTree([{id: 1, name: '总部', parent_id: 0, owner_userid: 5}])
        expect(tree[0]!.owner_userid).toBe(5)
    })
})

describe('withParents', () => {
    it('补上所有上级部门并排序', () => {
        expect(withParents([4], list)).toEqual([1, 2, 4])
        expect(withParents([3, 4], list)).toEqual([1, 2, 3, 4])
    })

    it('已经齐全时保持原顺序', () => {
        expect(withParents([2, 1], list)).toEqual([2, 1])
        expect(withParents([], list)).toEqual([])
    })
})

describe('missingParents', () => {
    it('按列表顺序返回尚未选中的上级部门', () => {
        expect(missingParents([4], list).map(item => item.id)).toEqual([1, 2])
        expect(missingParents([2, 4], list).map(item => item.id)).toEqual([1])
        expect(missingParents([1, 2, 4], list)).toEqual([])
        expect(missingParents([3], list)).toEqual([])
        expect(missingParents([], list)).toEqual([])
    })
})
