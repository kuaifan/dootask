import {afterEach, describe, expect, it} from 'vitest'
import {isOffice, previewOnly, previewUrl} from './content'

describe('previewOnly', () => {
    it('只读权限一律预览', () => {
        expect(previewOnly({type: 'document', permission: 0}, false)).toBe(true)
    })

    it('竖屏下文本以外的类型预览，文本可编辑', () => {
        expect(previewOnly({type: 'mind', permission: 1}, true)).toBe(true)
        expect(previewOnly({type: 'document', permission: 1}, true)).toBe(false)
        expect(previewOnly({type: 'mind', permission: 1}, false)).toBe(false)
    })
})

describe('isOffice', () => {
    it('Word、Excel、PPT 是 Office', () => {
        expect(['word', 'excel', 'ppt'].every(isOffice)).toBe(true)
        expect(isOffice('document')).toBe(false)
    })
})

describe('previewUrl', () => {
    const original = window.systemInfo

    afterEach(() => {
        window.systemInfo = original
    })

    it('带 key、版本号和时间戳，文件名编码', () => {
        window.systemInfo = {...original, origin: 'https://example.com/', version: '1.2.3'}
        const url = new URL(previewUrl({name: 'a b.pdf', key: 'k1'}, 100))
        expect(url.pathname.endsWith('/online/preview/a%20b.pdf')).toBe(true)
        expect(Object.fromEntries(url.searchParams)).toEqual({key: 'k1', version: '1.2.3', __: '100'})
    })

    it('key 是服务端编码好的，不再重复编码', () => {
        window.systemInfo = {...original, origin: 'https://example.com/', version: '1.2.3'}
        const url = previewUrl({name: 'a.pdf', key: 'uploads%2Fa.pdf%3Fname%3Da.pdf'}, 100)
        expect(url).toContain('?key=uploads%2Fa.pdf%3Fname%3Da.pdf&')
    })
})
