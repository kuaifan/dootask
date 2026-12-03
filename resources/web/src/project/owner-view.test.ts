import {describe, expect, it} from 'vitest'
import {normalizeOwnerIds} from './owner-view'

describe('normalizeOwnerIds', () => {
    it('只保留还在管的部门并去重', () => {
        expect(normalizeOwnerIds([3, '2', 2, 9], [1, 2, 3])).toEqual([3, 2])
    })

    it('一个都不剩时视为全部可管理部门', () => {
        expect(normalizeOwnerIds([9], [1, 2])).toEqual([1, 2])
        expect(normalizeOwnerIds([], [1, 2])).toEqual([1, 2])
    })
})
