import {describe, expect, it} from 'vitest'
import {detectLanguage} from './language'

describe('detectLanguage', () => {
    it('优先用已保存的语言', () => {
        expect(detectLanguage('ja', 'en-US')).toBe('ja')
    })

    it('保存的值无效时按浏览器语言推断', () => {
        expect(detectLanguage('xx', 'zh-CN')).toBe('zh')
        expect(detectLanguage(null, 'zh-HK')).toBe('zh-CHT')
        expect(detectLanguage(null, 'zh-TW')).toBe('zh-CHT')
        expect(detectLanguage(null, 'ko')).toBe('ko')
    })

    it('推断不出时用英文', () => {
        expect(detectLanguage(null, 'pt-BR')).toBe('en')
        expect(detectLanguage(null, 'en-US')).toBe('en')
    })
})
