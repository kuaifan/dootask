import {afterEach, describe, expect, it} from 'vitest'
import {originUrl} from './url'

describe('originUrl', () => {
    const original = window.systemInfo

    afterEach(() => {
        window.systemInfo = original
    })

    it('网页：拼到站点根地址', () => {
        window.systemInfo = {...original, origin: 'https://example.com/'}
        expect(originUrl('language/web/key.js')).toBe('https://example.com/language/web/key.js')
    })

    it('内置资源：相对当前页面', () => {
        window.systemInfo = {...original, origin: './'}
        expect(originUrl('images/logo.png')).toBe(new URL('images/logo.png', window.location.href).href)
    })

    it('绝对地址原样返回', () => {
        expect(originUrl('https://cdn.example.com/a.js')).toBe('https://cdn.example.com/a.js')
        expect(originUrl('//cdn.example.com/a.js')).toBe('//cdn.example.com/a.js')
        expect(originUrl('/api/test')).toBe('/api/test')
    })
})
