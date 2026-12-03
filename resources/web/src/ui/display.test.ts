import {describe, expect, it} from 'vitest'
import {badgeText} from './badge'
import {isCollapseOpen, toggleCollapse} from './collapse'
import {progressStatus, progressValue} from './progress'

describe('badgeText', () => {
    it('0 不显示，超过上限显示 max+，text 优先', () => {
        expect(badgeText(0, 99)).toBe('')
        expect(badgeText(5, 99)).toBe('5')
        expect(badgeText(100, 99)).toBe('99+')
        expect(badgeText(0, 99, 'new')).toBe('new')
    })
})

describe('collapse', () => {
    it('手风琴：再点收起为空', () => {
        expect(toggleCollapse('', 'a', true)).toBe('a')
        expect(toggleCollapse('a', 'b', true)).toBe('b')
        expect(toggleCollapse('a', 'a', true)).toBe('')
        expect(isCollapseOpen('a', 'a', true)).toBe(true)
    })

    it('多开：数组里加上 / 去掉，单个值当数组', () => {
        expect(toggleCollapse('', 'a', false)).toEqual(['a'])
        expect(toggleCollapse(['a'], 'b', false)).toEqual(['a', 'b'])
        expect(toggleCollapse(['a', 'b'], 'a', false)).toEqual(['b'])
        expect(isCollapseOpen(['a', 2], 2, false)).toBe(true)
        expect(isCollapseOpen('', 'a', false)).toBe(false)
    })
})

describe('progress', () => {
    it('取整夹到 0–100，到 100 自动成功', () => {
        expect(progressValue(-5)).toBe(0)
        expect(progressValue(45.8)).toBe(45)
        expect(progressValue(120)).toBe(100)
        expect(progressValue(Number.NaN)).toBe(0)
        expect(progressStatus('normal', 100)).toBe('success')
        expect(progressStatus('danger', 100)).toBe('danger')
        expect(progressStatus('normal', 99)).toBe('normal')
    })
})
