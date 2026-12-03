import {describe, expect, it} from 'vitest'
import {reportPeriod, reportTitle, reportUnread, searchKeys} from './rules'

describe('标题与周期', () => {
    it('去掉末尾最多两段周期', () => {
        expect(reportTitle('张三的周报[11月第3周][(2026-11-16~2026-11-22)]')).toBe('张三的周报')
        expect(reportTitle('张三的日报[2026-11-16]')).toBe('张三的日报')
        expect(reportTitle('普通标题')).toBe('普通标题')
    })

    it('两段时为"后一段 (前一段)"，外层括号去掉', () => {
        expect(reportPeriod('周报[11月第3周][(2026-11-16~2026-11-22)]')).toBe('2026-11-16~2026-11-22 (11月第3周)')
        expect(reportPeriod('日报[2026-11-16]')).toBe('2026-11-16')
        expect(reportPeriod('没有周期')).toBe('')
    })
})

describe('reportUnread', () => {
    it('只看我自己的已读状态', () => {
        const report = {receives_user: [{userid: 1, pivot: {receive_at: '', read: 1}}, {userid: 2, pivot: {receive_at: '', read: 0}}]}
        expect(reportUnread(report, 1)).toBe(false)
        expect(reportUnread(report, 2)).toBe(true)
        expect(reportUnread(report, 3)).toBe(false)
    })
})

describe('searchKeys', () => {
    it('没选汇报时间时去掉', () => {
        expect(searchKeys({key: 'a', created_at: []})).toEqual({key: 'a'})
        expect(searchKeys({key: '', created_at: ['2026-11-01', '2026-11-16']})).toEqual({key: '', created_at: ['2026-11-01', '2026-11-16']})
    })
})
