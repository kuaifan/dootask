import {describe, expect, it} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import {delayEnd, delayQuicks, fullRangeText, hasLoop, loopDays} from './edit'

describe('fullRangeText', () => {
    it('同一天只写一次日期', () => {
        expect(fullRangeText('2026-11-16 09:00', '2026-11-16 18:00')).toBe('2026/11/16 09:00 ~ 18:00')
    })
    it('同年跨天省掉年份和整天时间', () => {
        expect(fullRangeText('2026-11-16 00:00', '2026-11-18 23:59')).toBe('2026/11/16 ~ 11/18')
    })
    it('跨年写全', () => {
        expect(fullRangeText('2026-12-30 09:00', '2027-01-02 18:00')).toBe('2026/12/30 09:00 ~ 2027/01/02 18:00')
    })
})

describe('loop', () => {
    it('从不 / 空不算周期', () => {
        expect(hasLoop('never')).toBe(false)
        expect(hasLoop(null)).toBe(false)
        expect(hasLoop('week')).toBe(true)
    })
    it('自定义天数', () => {
        expect(loopDays('12')).toBe(12)
        expect(loopDays('week')).toBe(0)
    })
})

describe('delayQuicks', () => {
    const now = dayjs('2026-11-16 10:00')
    it('今天下班前、明天下班前都没过时排在最前', () => {
        const list = delayQuicks('2026-11-16 12:00', '18:00', now)
        expect(list.slice(0, 2)).toEqual([
            {time: 6, type: 'hour', name: '今天下班前'},
            {time: 1.25, type: 'day', name: '明天下班前'},
        ])
        expect(list.slice(2).map(item => item.days)).toEqual([1, 2, 3, 5])
    })
    it('今天下班前超过 24 小时换成天', () => {
        expect(delayQuicks('2026-11-14 18:00', '18:00', now)[0]).toEqual({time: 2, type: 'day', name: '今天下班前'})
    })
    it('已经过了的不显示', () => {
        expect(delayQuicks('2026-11-20 18:00', '18:00', now).map(item => item.days)).toEqual([1, 2, 3, 5])
    })
})

describe('delayEnd', () => {
    it('按小时 / 天加上去', () => {
        expect(delayEnd('2026-11-16 18:00:00', 'hour', 1.5)).toBe('2026-11-16 19:30:00')
        expect(delayEnd('2026-11-16 18:00:00', 'day', 2)).toBe('2026-11-18 18:00:00')
    })
})
