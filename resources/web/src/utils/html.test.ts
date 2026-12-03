import {describe, expect, it} from 'vitest'
import {decodeEntities} from './html'

describe('decodeEntities', () => {
    it('命名实体、数字实体转回文字', () => {
        expect(decodeEntities('&ldquo;测试&rdquo;&nbsp;&mdash;&#39;a&#x27;')).toBe('“测试” —\'a\'')
    })

    it('标签原样保留，不执行', () => {
        expect(decodeEntities('&lt;b&gt;<img src=x onerror=alert(1)>')).toBe('<b><img src=x onerror=alert(1)>')
    })
})
