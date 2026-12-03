import {describe, expect, it} from 'vitest'
import {rangeText, timesConfirm, timesDays, withWorkTime} from './times'
import type {Task} from './types'

function task(fields: Partial<Task> & {id: number}): Task {
    return {parent_id: 0, project_id: 1, column_id: 1, name: `任务${fields.id}`, ...fields}
}

describe('withWorkTime', () => {
    it('整天换成上下班时间', () => {
        expect(withWorkTime(['2026-11-16 00:00', '2026-11-18 23:59'], ['08:30', '17:30'])).toEqual(['2026-11-16 08:30', '2026-11-18 17:30'])
        expect(withWorkTime(['2026-11-16 00:00', '2026-11-18 00:00'])).toEqual(['2026-11-16 09:00', '2026-11-18 18:00'])
    })

    it('选了具体时间、不完整的原样返回', () => {
        expect(withWorkTime(['2026-11-16 10:00', '2026-11-18 23:59'])).toEqual(['2026-11-16 10:00', '2026-11-18 23:59'])
        expect(withWorkTime([])).toEqual([])
    })
})

describe('timesDays', () => {
    it('不足一天按一天', () => {
        expect(timesDays(['2026-11-16 09:00', '2026-11-16 18:00'])).toBe(1)
        expect(timesDays(['2026-11-16 09:00', '2026-11-19 18:00'])).toBe(4)
    })

    it('没有时间、结束早于开始为 0', () => {
        expect(timesDays([])).toBe(0)
        expect(timesDays(['2026-11-16 09:00', '2026-11-15 09:00'])).toBe(0)
    })
})

describe('rangeText', () => {
    it('同一天只写一次日期', () => {
        expect(rangeText('2026-11-16 09:00', '2026-11-16 18:00')).toBe('26/11/16 09:00 ~ 18:00')
    })

    it('跨天省掉 00:00 和 23:59，同年不写年份', () => {
        expect(rangeText('2026-11-16 00:00', '2026-11-18 23:59')).toBe('26/11/16 ~ 11/18')
        expect(rangeText('2026-12-30 09:00', '2027-01-02 18:00')).toBe('26/12/30 09:00 ~ 27/01/02 18:00')
    })
})

describe('timesConfirm', () => {
    const parent = task({id: 1, start_at: '2026-11-10 09:00:00', end_at: '2026-11-20 18:00:00'})
    const sub = task({id: 2, parent_id: 1, start_at: '2026-11-12 09:00:00', end_at: '2026-11-14 18:00:00', name: '子'})

    it('子任务超出主任务时间时提示同步修改主任务', () => {
        expect(timesConfirm([parent, sub], 2, ['2026-11-12 09:00', '2026-11-14 18:00'])).toBeNull()
        expect(timesConfirm([parent, sub], 2, ['2026-11-08 09:00', '2026-11-14 18:00'])?.title).toBe('更新子任务')
        expect(timesConfirm([parent, sub], 2, ['2026-11-12 09:00', '2026-11-22 18:00'])?.content).toContain('结束时间')
    })

    it('主任务时间缩进子任务时间内时提示同步修改子任务', () => {
        expect(timesConfirm([parent, sub], 1, ['2026-11-13 09:00', '2026-11-20 18:00'])?.content).toContain('子')
        expect(timesConfirm([parent, sub], 1, ['2026-11-01 09:00', '2026-11-30 18:00'])).toBeNull()
    })

    it('清除时间总要确认', () => {
        expect(timesConfirm([parent], 1, [])?.content).toBe('你确定要取消任务时间吗？')
        expect(timesConfirm([parent, sub], 1, [])?.title).toBe('更新主任务')
    })
})
