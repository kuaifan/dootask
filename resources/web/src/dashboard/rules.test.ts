import {describe, expect, it} from 'vitest'
import type {Task} from '@/task/types'
import {dayjs} from '@/utils/dayjs'
import {collapseStrategy, completedText, deadlineText, deadlineTone, dueTodayCount, greeting, overdueMaxDays, todayNearest} from './rules'

const now = dayjs('2026-11-16 10:30:00')

function task(patch: Partial<Task>): Task {
    return {id: 1, name: 'T', project_id: 1, column_id: 1, parent_id: 0, ...patch} as Task
}

describe('deadlineTone / deadlineText', () => {
    it('已过截止：按自然日算逾期天数，当天内按小时（至少 1 小时）', () => {
        expect(deadlineTone('2026-11-14 18:00:00', now)).toBe('overdue')
        expect(deadlineText('2026-11-14 18:00:00', now)).toBe('逾期 2 天')
        expect(deadlineText('2026-11-16 10:10:00', now)).toBe('逾期 1 小时')
        expect(deadlineText('2026-11-16 07:00:00', now)).toBe('逾期 3 小时')
    })

    it('今天、明天显示时刻，今年显示月日，跨年显示完整日期', () => {
        expect(deadlineTone('2026-11-16 18:00:00', now)).toBe('today')
        expect(deadlineText('2026-11-16 18:00:00', now)).toBe('今天 18:00')
        expect(deadlineTone('2026-11-17 09:00:00', now)).toBe('')
        expect(deadlineText('2026-11-17 09:00:00', now)).toBe('明天 09:00')
        expect(deadlineText('2026-12-01 09:00:00', now)).toBe('12-01')
        expect(deadlineText('2027-01-02 09:00:00', now)).toBe('2027-01-02')
        expect(deadlineText(null, now)).toBe('')
    })
})

describe('completedText', () => {
    it('今天 / 昨天 / 月日', () => {
        expect(completedText('2026-11-16 09:05:00', now)).toBe('今天 09:05')
        expect(completedText('2026-11-15 22:00:00', now)).toBe('昨天 22:00')
        expect(completedText('2026-11-10 08:00:00', now)).toBe('11月10日 08:00')
    })
})

describe('greeting', () => {
    it('按时段问候，系统欢迎语优先并替换昵称', () => {
        expect(greeting(dayjs('2026-11-16 04:00:00'), '小明')).toBe('夜深了，小明')
        expect(greeting(dayjs('2026-11-16 08:00:00'), '小明')).toBe('早上好，小明')
        expect(greeting(dayjs('2026-11-16 12:00:00'), '小明')).toBe('中午好，小明')
        expect(greeting(dayjs('2026-11-16 15:00:00'), '小明')).toBe('下午好，小明')
        expect(greeting(dayjs('2026-11-16 20:00:00'), '小明')).toBe('晚上好，小明')
        expect(greeting(now, '小明', '欢迎 {username}，{username}')).toBe('欢迎 小明，小明')
    })
})

describe('统计提示', () => {
    it('超期最久天数、今日最早截止、今天到期数', () => {
        const list = [task({end_at: '2026-11-10 09:00:00'}), task({end_at: '2026-11-16 18:00:00'}), task({end_at: '2026-11-16 12:00:00'}), task({})]
        expect(overdueMaxDays(list, now)).toBe(6)
        expect(todayNearest(list)).toBe('09:00')
        expect(todayNearest([task({end_at: '2026-11-16 18:00:00'}), task({end_at: '2026-11-16 12:00:00'})])).toBe('12:00')
        expect(todayNearest([])).toBe('')
        expect(dueTodayCount(list, now)).toBe(2)
    })
})

describe('collapseStrategy', () => {
    it('有超期或今日到期时收起待开始', () => {
        expect(collapseStrategy({overdue: 1, today: 0, upcoming: 2})).toEqual(['upcoming'])
        expect(collapseStrategy({overdue: 0, today: 1, upcoming: 2})).toEqual(['upcoming'])
        expect(collapseStrategy({overdue: 0, today: 0, upcoming: 2})).toEqual([])
        expect(collapseStrategy({overdue: 1, today: 1, upcoming: 0})).toEqual([])
    })
})
