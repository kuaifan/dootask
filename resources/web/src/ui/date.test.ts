import {describe, expect, it} from 'vitest'
import {fromCalendarDate, parseDate, parseTime, toCalendarDate} from './date'

describe('parseDate', () => {
    it('空值与无法识别的值为 null', () => {
        for (const value of ['', null, undefined, 'abc']) {
            expect(parseDate(value)).toBeNull()
        }
    })

    it('Date、时间戳、字符串，传 format 时按格式解析', () => {
        expect(parseDate(new Date(2026, 10, 15))!.format('YYYY-MM-DD')).toBe('2026-11-15')
        expect(parseDate(new Date(2026, 0, 2, 8, 30).getTime())!.format('YYYY-MM-DD HH:mm')).toBe('2026-01-02 08:30')
        expect(parseDate('2026-11-15 09:05')!.format('HH:mm')).toBe('09:05')
        expect(parseDate('15/11/2026', 'DD/MM/YYYY')!.format('YYYY-MM-DD')).toBe('2026-11-15')
    })
})

describe('parseTime', () => {
    it('补零、去掉秒，越界或格式不对为空', () => {
        expect(parseTime('8:30')).toBe('08:30')
        expect(parseTime('23:59:59')).toBe('23:59')
        expect(parseTime('24:00')).toBe('')
        expect(parseTime('12:60')).toBe('')
        expect(parseTime('')).toBe('')
        expect(parseTime(null)).toBe('')
    })
})

describe('日历日期互转', () => {
    it('只保留年月日', () => {
        const date = toCalendarDate(parseDate(new Date(2026, 1, 28, 23, 59))!)
        expect([date.year, date.month, date.day]).toEqual([2026, 2, 28])
        expect(fromCalendarDate(date).format('YYYY-MM-DD HH:mm')).toBe('2026-02-28 00:00')
    })
})
