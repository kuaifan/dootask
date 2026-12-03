import {describe, expect, it} from 'vitest'
import {formatDateTime, serializeDates} from './dates'

describe('serializeDates', () => {
    const date = new Date(2026, 0, 2, 3, 4, 5)

    it('格式化 Date', () => {
        expect(formatDateTime(date)).toBe('2026-01-02 03:04:05')
    })

    it('递归转换 Date 和带 toDate() 的对象，其余不变', () => {
        const dayjsLike = {toDate: () => date}
        expect(serializeDates({a: date, b: [dayjsLike], c: {d: 'x', e: 1}})).toEqual({
            a: '2026-01-02 03:04:05',
            b: ['2026-01-02 03:04:05'],
            c: {d: 'x', e: 1},
        })
    })
})
