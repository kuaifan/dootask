import {describe, expect, it} from 'vitest'
import {pageCount, pageItems} from './page'

describe('pageCount', () => {
    it('至少 1 页，向上取整', () => {
        expect(pageCount(0, 10)).toBe(1)
        expect(pageCount(10, 10)).toBe(1)
        expect(pageCount(11, 10)).toBe(2)
    })
})

describe('pageItems', () => {
    it('不超过 7 页全部显示', () => {
        expect(pageItems(1, 1)).toEqual([1])
        expect(pageItems(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
    })

    it('靠前只在后面省略', () => {
        expect(pageItems(1, 20)).toEqual([1, 2, 3, 4, 5, 6, 'more', 20])
        expect(pageItems(4, 20)).toEqual([1, 2, 3, 4, 5, 6, 'more', 20])
    })

    it('中间两边省略，当前页前后各 2 页', () => {
        expect(pageItems(10, 20)).toEqual([1, 'more', 8, 9, 10, 11, 12, 'more', 20])
    })

    it('靠后只在前面省略', () => {
        expect(pageItems(20, 20)).toEqual([1, 'more', 15, 16, 17, 18, 19, 20])
        expect(pageItems(17, 20)).toEqual([1, 'more', 15, 16, 17, 18, 19, 20])
    })
})
