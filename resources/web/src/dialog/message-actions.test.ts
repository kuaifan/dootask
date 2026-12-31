import {describe, expect, it} from 'vitest'
import {renderMarkdown} from '@/ui/markdown/render'
import {normalizeCopiedText, renderedText} from './message-actions'
import type {DialogMessage} from './types'

function makeMessage(markdown: boolean): DialogMessage {
    return {
        id: 1,
        dialog_id: 1,
        userid: 1,
        type: 'text',
        msg: {type: markdown ? 'md' : 'text', text: 'content'},
    } as DialogMessage
}

describe('normalizeCopiedText', () => {
    it('非 Markdown 消息统一换行符并压平段落/列表间的双换行', () => {
        expect(normalizeCopiedText('第一行\r\n\r\n第二行\n\n第三行\n', false)).toBe('第一行\n第二行\n第三行')
    })

    it('Markdown 消息保留段落间单个空行，压缩多余连续空行', () => {
        expect(normalizeCopiedText('标题\n\n\n\n正文\r\n\r\n列表\n', true)).toBe('标题\n\n正文\n\n列表')
    })
})

describe('renderedText', () => {
    it('元素为空时返回 null', () => {
        expect(renderedText(null, makeMessage(false))).toBeNull()
    })

    it('复制含 Markdown 代码块的消息时移除顶部语言栏与复制按钮，且不改动原始 DOM', () => {
        const host = document.createElement('div')
        const content = document.createElement('div')
        content.innerHTML = `<div class="markdown-body">${renderMarkdown('说明文字 😀\n\n```ts\nconst a = 1\nconst b = 2\n```\n\n结束段')}</div>`
        host.appendChild(content)
        document.body.appendChild(host)
        try {
            const text = renderedText(content, makeMessage(true))
            expect(text).toContain('说明文字 😀')
            expect(text).toContain('const a = 1')
            expect(text).toContain('const b = 2')
            expect(text).toContain('结束段')
            expect(text).not.toContain('复制')
            expect(text).not.toMatch(/^ts\b/m)
            // 原始 DOM 上的代码块头部保持完整
            expect(content.querySelector('.code-block-header')).not.toBeNull()
            expect(content.querySelector('.code-block-copy')?.textContent).toBe('复制')
        } finally {
            host.remove()
        }
    })

    it('包含多个代码块时全部移除头部操作栏', () => {
        const content = document.createElement('div')
        content.innerHTML = `<div class="markdown-body">${renderMarkdown('```js\nfoo()\n```\n\n```python\nbar()\n```')}</div>`
        const text = renderedText(content, makeMessage(true))
        expect(text).toContain('foo()')
        expect(text).toContain('bar()')
        expect(text).not.toContain('复制')
        expect(text).not.toContain('python')
    })

    it('普通文本消息保留多行内容与 Emoji', () => {
        const content = document.createElement('div')
        Object.defineProperty(content, 'innerText', {value: '第一行 😀\n\n第二行'})
        expect(renderedText(content, makeMessage(false))).toBe('第一行 😀\n第二行')
    })
})
