import {describe, expect, it, vi} from 'vitest'
import {complaintImages, complaintTypes} from './complaint'

vi.mock('@/i18n', () => ({$L: (text: string) => text}))
vi.mock('@/platform/url', () => ({apiUrl: (path: string) => `https://host/api/${path}`}))

describe('举报', () => {
    it('7 种类型', () => {
        expect(complaintTypes().map(item => item.id)).toEqual([10, 20, 30, 40, 50, 60, 70])
    })

    it('举报图：JSON 字符串或数组，坏数据当没有', () => {
        expect(complaintImages('["uploads/a.png"]')).toEqual([{src: 'https://host/api/../uploads/a.png', width: 0, height: 0}])
        expect(complaintImages(['uploads/b.png', ''])).toHaveLength(1)
        expect(complaintImages('[]')).toEqual([])
        expect(complaintImages('oops')).toEqual([])
        expect(complaintImages(null)).toEqual([])
    })
})
