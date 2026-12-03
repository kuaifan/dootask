import {describe, expect, it} from 'vitest'
import {historyTimeText, normalizeRecord, pushHistory, type AiSearchHistoryItem} from './search-history'
import {dayjs} from '@/utils/dayjs'

const item = (id: number, keyword: string, time = 0): AiSearchHistoryItem => ({id, keyword, time})

describe('AI 搜索记录', () => {
    it('读出时去掉残缺项，最多 5 条', () => {
        expect(normalizeRecord(undefined)).toEqual({used: false, history: []})
        const history = [item(1, 'a'), item(0, 'b'), item(2, ''), ...[3, 4, 5, 6, 7].map(id => item(id, `k${id}`))]
        expect(normalizeRecord({used: true, history}).history.map(old => old.id)).toEqual([1, 3, 4, 5, 6])
    })

    it('新记录放最前，同会话、同内容的旧记录去掉', () => {
        const history = [item(1, 'a'), item(2, 'b'), item(3, 'c')]
        expect(pushHistory(history, item(2, 'x')).map(old => old.id)).toEqual([2, 1, 3])
        expect(pushHistory(history, item(9, 'c')).map(old => old.id)).toEqual([9, 1, 2])
        const full = [1, 2, 3, 4, 5].map(id => item(id, `k${id}`))
        expect(pushHistory(full, item(6, 'k6')).map(old => old.id)).toEqual([6, 1, 2, 3, 4])
    })

    it('时间：刚刚、分钟、小时、天，7 天以上显示日期', () => {
        const now = dayjs('2026-11-17 12:00:00').unix()
        expect(historyTimeText(0, now)).toBe('')
        expect(historyTimeText(now - 30, now)).toBe('刚刚')
        expect(historyTimeText(now - 125, now)).toBe('2分钟前')
        expect(historyTimeText(now - 3 * 3600, now)).toBe('3小时前')
        expect(historyTimeText(now - 2 * 86400, now)).toBe('2天前')
        expect(historyTimeText(now - 8 * 86400, now)).toBe('11-09')
    })
})
