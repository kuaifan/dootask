import {describe, expect, it} from 'vitest'
import {routeId} from '@/app/single'
import {fileSource, isLongTextName, singleFileTitle} from './single'

describe('文件独立页', () => {
    it('路由参数：正整数，非法为 0', () => {
        expect(routeId('12')).toBe(12)
        expect(routeId('1a')).toBe(0)
        expect(routeId(undefined)).toBe(0)
        expect(routeId(['3'])).toBe(0)
    })

    it('数字按文件 id，否则按分享码', () => {
        expect(fileSource('8')).toEqual({id: 8, code: ''})
        expect(fileSource('aB3x')).toEqual({id: 0, code: 'aB3x'})
    })

    it('标题：历史版本优先，否则"名称 [创建时间]"', () => {
        const file = {name: '方案', created_at: '2026-11-15 09:00:00'}
        expect(singleFileTitle(file, '方案.md [2026-11-16 10:00]')).toBe('方案.md [2026-11-16 10:00]')
        expect(singleFileTitle(file, undefined)).toBe('方案 [2026-11-15 09:00:00]')
        expect(singleFileTitle(null, '')).toBe('')
    })

    it('长文本转存文件', () => {
        expect(isLongTextName('LongText-1.txt')).toBe(true)
        expect(isLongTextName('a.txt')).toBe(false)
    })
})
