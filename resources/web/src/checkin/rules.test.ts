import {describe, expect, it} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import {calendarCells, cleanDevices, latelyDays, sectionLines} from './rules'

describe('最近签到', () => {
    it('取今天往前 5 天，没有记录的为未签到', () => {
        const list = [{date: '2026-11-16', section: [['09:00', '18:00']] as [string, string?][]}, {date: '2026-11-14', section: [['09:10']] as [string, string?][]}]
        const days = latelyDays(list, dayjs('2026-11-16 10:00'))
        expect(days.map(({date}) => date)).toEqual(['2026-11-16', '2026-11-15', '2026-11-14', '2026-11-13', '2026-11-12'])
        expect(days[1]!.section).toEqual([])
        expect(sectionLines(days[0])).toEqual(['09:00 - 18:00'])
        expect(sectionLines(days[2])).toEqual(['09:10 - none'])
    })
})

describe('月历', () => {
    it('6 行 7 列、周日开头，标出今天和非本月', () => {
        const cells = calendarCells(dayjs('2026-11-01'), dayjs('2026-11-16'))
        expect(cells).toHaveLength(6)
        expect(cells.every(row => row.length === 7)).toBe(true)
        // 2026-11-01 是周日
        expect(cells[0]![0]).toMatchObject({date: '2026-11-01', inMonth: true})
        expect(cells.flat().filter(cell => cell.today).map(({date}) => date)).toEqual(['2026-11-16'])
        expect(cells[5]![6]).toMatchObject({date: '2026-12-12', inMonth: false})
    })

    it('月初不是周日时从上月补齐', () => {
        expect(calendarCells(dayjs('2026-12-01'), dayjs('2026-11-16'))[0]![0]).toMatchObject({date: '2026-11-29', inMonth: false})
    })
})

describe('cleanDevices', () => {
    it('去空格，只留格式正确的 MAC', () => {
        expect(cleanDevices([
            {mac: ' aa:bb:cc:dd:ee:ff ', remark: ' 办公室 '},
            {mac: 'aa:bb:cc', remark: ''},
            {mac: '', remark: 'x'},
        ])).toEqual([{mac: 'aa:bb:cc:dd:ee:ff', remark: '办公室'}])
    })
})
