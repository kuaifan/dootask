import {describe, expect, it} from 'vitest'
import {isPageHistoryUncertain} from './host'

describe('isPageHistoryUncertain', () => {
    it('同源 iframe 支持 Navigation API 时按索引变化判断，不受顶层 50 条上限影响', () => {
        expect(isPageHistoryUncertain(0, 0, 50)).toBe(false)
        expect(isPageHistoryUncertain(2, 2, 50)).toBe(false)
        expect(isPageHistoryUncertain(0, 1, 50)).toBe(true)
        expect(isPageHistoryUncertain(2, 1, 10)).toBe(true)
    })

    it('同源 iframe 自身达到 50 条上限时保守拦截', () => {
        expect(isPageHistoryUncertain(49, 49, 50)).toBe(true)
    })

    it('跨域或不支持 Navigation API 时，顶层满 50 条保守拦截，未满交由 history.length 判断', () => {
        expect(isPageHistoryUncertain(0, null, 10)).toBe(false)
        expect(isPageHistoryUncertain(null, null, 49)).toBe(false)
        expect(isPageHistoryUncertain(undefined, null, 49)).toBe(false)
        expect(isPageHistoryUncertain(0, null, 50)).toBe(true)
        expect(isPageHistoryUncertain(null, null, 50)).toBe(true)
    })
})
