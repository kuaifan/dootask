import {describe, expect, it} from 'vitest'
import {isMarkdownFormat} from './markdown-detect'

describe('isMarkdownFormat', () => {
    it('识别标题、代码块、链接', () => {
        expect(isMarkdownFormat('<p># 标题</p><p>正文</p>')).toBe(true)
        expect(isMarkdownFormat('<p>```</p><p>const a = 1</p><p>```</p>')).toBe(true)
        expect(isMarkdownFormat('<p>看 [文档](https://a.com)</p>')).toBe(true)
    })

    it('权重不足的不算', () => {
        expect(isMarkdownFormat('<p>- 一项</p>')).toBe(false)
        expect(isMarkdownFormat('<p>普通文字</p>')).toBe(false)
        expect(isMarkdownFormat('')).toBe(false)
    })

    it('用了富文本格式或提及的不算', () => {
        expect(isMarkdownFormat('<p><strong>粗</strong> # 标题</p>')).toBe(false)
        expect(isMarkdownFormat('<p><span class="mention" data-id="1">@a</span></p><p># 标题</p>')).toBe(false)
    })
})
