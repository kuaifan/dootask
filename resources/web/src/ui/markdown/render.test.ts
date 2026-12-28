import {describe, expect, it} from 'vitest'
import {aiActions, mergeToolUse, renderMarkdown} from './render'

describe('Markdown 渲染与安全净化', () => {
    it('保留标题、表格、代码块高亮、思考过程、AI 动作、深链与图片容器', () => {
        const md = [
            '# 标题',
            '',
            '| 列1 | 列2 |',
            '| --- | --- |',
            '| A | B |',
            '',
            '```ts',
            'const x: number = 1',
            '```',
            '',
            ':::reasoning',
            '思考内容',
            ':::',
            '',
            '> <tool-use>Tool: search</tool-use>',
            '> <tool-use>Tool: search</tool-use>',
            '',
            ':::ai-action{type="description" task="12" msg="34"}:::',
            '',
            '[外部链接](https://example.com)',
            '![示例图](https://example.com/a.png)',
        ].join('\n')

        const html = renderMarkdown(md)
        expect(html).toContain('<h1>标题</h1>')
        expect(html).toContain('<table>')
        expect(html).toContain('class="code-block"')
        expect(html).toContain('class="hljs code-block-body"')
        expect(html).toContain('class="hljs-keyword"')
        expect(html).toContain('class="code-block-copy"')
        expect(html).toContain('class="reasoning"')
        expect(html).toContain('<tool-use>Tool: search x 2</tool-use>')
        expect(html).toContain('href="dootask://ai-apply/description/12/34"')
        expect(html).toContain('href="dootask://ai-dismiss/description/12/34"')
        expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">外部链接</a>')
        expect(html).toContain('<div class="image-box"><img src="https://example.com/a.png" alt="示例图"></div>')
    })

    it('保留 KaTeX 数学公式（含 MathML、根号及 \\vec{v} / \\vec{AB} 几何 SVG）', () => {
        const html = renderMarkdown('行内 $a^2 + b^2 = c^2$、$\\vec{v}$ 与 $\\vec{AB}$ 及块级\n\n$$\\frac{a}{b} + \\sqrt{x^2 + y^2}$$')
        expect(html).toContain('class="katex"')
        expect(html).toContain('<math xmlns="http://www.w3.org/1998/Math/MathML"')
        expect(html).toContain('<mfrac>')
        expect(html).toContain('<msqrt>')
        expect(html).toContain('<annotation encoding="application/x-tex">')
        expect(html).toContain('<svg ')
        expect(html).toContain('style="width:0.471em"')
        expect(html).toContain('<path ')
    })

    it('保留任务列表复选框与流式占位光标', () => {
        expect(renderMarkdown('...')).toBe('<div class="input-blink"></div>')
        const html = renderMarkdown('<ul><li><input type="checkbox" disabled checked> 已完成</li></ul>')
        expect(html).toContain('<input type="checkbox" disabled="" checked="">')
    })

    it('彻底拦截 Markdown 中的内嵌 HTML 与链接 XSS 载荷', () => {
        const htmlPayloads = [
            '<script>alert(1)</script>',
            '<img src=x onerror=alert(1)>',
            '<svg onload=alert(1)></svg>',
            '<iframe src="https://evil.com" srcdoc="<script>alert(1)</script>"></iframe>',
            '<details open ontoggle="alert(1)"><summary>点我</summary>内容</details>',
            '<style>body{display:none}</style><p>正文</p>',
            '<a href="JaVaScRiPt:alert(1)">点我</a>',
            '<a href="data:text/html,<script>alert(1)</script>">点我</a>',
            '<img src="data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+">',
            '<html><head><link rel="stylesheet" href="https://evil.com/x.css"><script>alert(1)</script></head><body><p>安全正文</p></body></html>',
        ]
        for (const payload of htmlPayloads) {
            const html = renderMarkdown(payload)
            expect(html).not.toMatch(/<script|<svg|<iframe|<style|<link/i)
            expect(html).not.toMatch(/\bon\w+\s*=/i)
            expect(html).not.toContain('javascript:')
            expect(html).not.toContain('data:text/html')
            expect(html).not.toContain('data:image/svg+xml')
        }
        // Markdown 语法的 javascript: 链接不会被渲染成可执行 <a>
        const mdLink = renderMarkdown('[点我](javascript:alert(1))')
        expect(mdLink).not.toContain('<a')
        expect(renderMarkdown('<html><head><style>x{}</style></head><body><p>安全正文</p></body></html>')).toContain('<p>安全正文</p>')
    })

    it('aiActions 参数安全编码与 mergeToolUse 合并', () => {
        expect(mergeToolUse('> <tool-use>Tool: a</tool-use>\n\n> <tool-use>Tool: a</tool-use>\n> <tool-use>Tool: b</tool-use>'))
            .toBe('> <tool-use>Tool: a x 2, b</tool-use>')
        const actionHtml = aiActions(':::ai-action{type="description" task="1" msg="2"}:::')
        expect(actionHtml).toContain('href="dootask://ai-apply/description/1/2"')
    })
})
