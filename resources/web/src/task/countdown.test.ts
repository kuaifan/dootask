import {describe, expect, it, vi} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import {formatCountdown, formatDuration} from './countdown'

vi.mock('@/i18n', () => ({$L: (text: string) => text}))

describe('formatDuration', () => {
    it('一天以上显示天和最大的非零单位', () => {
        expect(formatDuration(86400 + 2 * 3600 + 5)).toBe('1d,02h')
        expect(formatDuration(2 * 86400 + 3 * 60)).toBe('2d,03min')
        expect(formatDuration(86400 + 7)).toBe('1d,07s')
        expect(formatDuration(3 * 86400)).toBe('3d')
    })

    it('一天以内显示时分秒', () => {
        expect(formatDuration(3600 + 2 * 60 + 3)).toBe('01:02:03')
        expect(formatDuration(2 * 60 + 3)).toBe('02:03')
        expect(formatDuration(9)).toBe('09s')
    })

    it('负数（已超期）带 -', () => {
        expect(formatDuration(-(3600 + 60))).toBe('-01:01:00')
        expect(formatDuration(-86400)).toBe('-1d')
    })
})

describe('formatCountdown', () => {
    const now = dayjs('2026-11-16 10:00:00')

    it('正好到点为 0s', () => {
        expect(formatCountdown('2026-11-16 10:00:00', now)).toBe('0s')
    })

    it('一周内为剩余 / 超出时长', () => {
        expect(formatCountdown('2026-11-16 12:30:00', now)).toBe('02:30:00')
        expect(formatCountdown('2026-11-15 10:00:00', now)).toBe('-1d')
    })

    it('一周以外显示日期', () => {
        expect(formatCountdown('2026-12-01 09:00:00', now)).toBe('12-01')
        expect(formatCountdown('2027-02-01 09:00:00', now)).toBe('2027-02-01')
    })
})
