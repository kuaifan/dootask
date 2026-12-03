import {describe, expect, it, vi} from 'vitest'
import {ref} from 'vue'
import type {Task} from '@/task/types'
import {dayjs} from '@/utils/dayjs'
vi.mock('@/system/theme', () => ({themeName: ref('light')}))

import {calendarTasks, eventTitle, movedTimes, rangeText, selectionTimes, toEvents} from './rules'

function task(fields: Partial<Task> & {id: number}): Task {
    return {parent_id: 0, project_id: 1, column_id: 1, name: `任务${fields.id}`, owner: 1, end_at: '2026-11-20 18:00:00', ...fields}
}

describe('calendarTasks', () => {
    it('只要未归档、有截止时间、我负责的；刚完成的暂时保留', () => {
        const list = [
            task({id: 1}),
            task({id: 2, archived_at: '2026-11-01 00:00:00'}),
            task({id: 3, end_at: null}),
            task({id: 4, owner: 0}),
            task({id: 5, complete_at: '2026-11-15 10:00:00'}),
            task({id: 6, complete_at: '2026-11-15 10:00:00'}),
        ]
        expect(calendarTasks(list, [6], () => undefined).map(({id}) => id)).toEqual([1, 6])
    })

    it('主任务也在时子任务并进主任务', () => {
        const list = [task({id: 1}), task({id: 2, parent_id: 1})]
        const result = calendarTasks(list, [], id => list.find(item => item.id === id))
        expect(result.map(({id}) => id)).toEqual([1])
        expect(result[0]!.sub_my).toHaveLength(1)
    })
})

describe('eventTitle', () => {
    it('前缀依次为超期、工作流状态、子任务、子任务数', () => {
        const base = {...task({id: 1}), sub_top: false, sub_my: []}
        expect(eventTitle(base)).toBe('任务1')
        expect(eventTitle({...base, overdue: true, flow_item_name: '进行中', sub_top: true})).toBe('[超期] [进行中] [子任务] 任务1')
        expect(eventTitle({...base, sub_my: [task({id: 2, parent_id: 1})]})).toBe('[+1] 任务1')
    })
})

describe('toEvents', () => {
    const now = dayjs('2026-11-16 12:00:00')
    const display = (fields: Partial<Task> & {id: number}) => ({...task(fields), sub_top: false, sub_my: []})

    it('跨过今天整天的为全天事件', () => {
        const [allday, time] = toEvents([
            display({id: 1, start_at: '2026-11-10 09:00:00', end_at: '2026-11-20 18:00:00'}),
            display({id: 2, start_at: '2026-11-16 09:00:00', end_at: '2026-11-16 18:00:00'}),
        ], now)
        expect(allday).toMatchObject({id: '1', calendarId: '1', isAllday: true, category: 'allday'})
        expect(time).toMatchObject({isAllday: false, category: 'time'})
    })

    it('边框用优先级色，没有时同底色；已完成灰色；超期红字', () => {
        const [normal, plain, done, overdue] = toEvents([
            display({id: 1, p_color: 'red'}),
            display({id: 2}),
            display({id: 3, complete_at: '2026-11-15 10:00:00', p_color: 'red'}),
            display({id: 4, overdue: true}),
        ], now)
        expect(normal).toMatchObject({color: 'var(--color-text-2)', borderColor: 'red'})
        expect(plain!.borderColor).toBe(plain!.backgroundColor)
        expect(done).toMatchObject({color: 'var(--color-text-4)', borderColor: 'var(--color-separator)'})
        expect(overdue!.color).toBe('var(--color-danger-text)')
        expect(overdue!.backgroundColor).toContain('--color-danger')
    })
})

describe('rangeText', () => {
    const date = dayjs('2026-11-16')

    it('月、日、周', () => {
        expect(rangeText('month', date, date, date)).toBe('2026.11')
        expect(rangeText('day', date, date, date)).toBe('2026.11.16')
        expect(rangeText('week', date, dayjs('2026-11-15'), dayjs('2026-11-21'))).toBe('2026.11.15 ~ 11.21')
    })

    it('跨年两头都带年份', () => {
        expect(rangeText('week', date, dayjs('2026-12-27'), dayjs('2027-01-02'))).toBe('2026.12.27 ~ 2027.01.02')
    })
})

describe('拖选与拖动', () => {
    it('月视图拖选按整天', () => {
        const start = new Date('2026-11-16T10:30:00')
        const end = new Date('2026-11-18T10:30:00')
        expect(selectionTimes(start, end, 'month')).toEqual(['2026-11-16 00:00', '2026-11-18 00:00'])
        expect(selectionTimes(start, end, 'week')).toEqual(['2026-11-16 10:30', '2026-11-18 10:30'])
    })

    it('变化不到 1 分钟不提交；只改一头时另一头沿用', () => {
        const times = {start_at: '2026-11-16 09:00:00', end_at: '2026-11-16 18:00:00'}
        expect(movedTimes(times, {start: new Date('2026-11-16T09:00:30')})).toBeNull()
        expect(movedTimes(times, {end: {toDate: () => new Date('2026-11-16T20:00:00')}})).toEqual(['2026-11-16 09:00', '2026-11-16 20:00'])
    })
})
