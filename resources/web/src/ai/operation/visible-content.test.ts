import {describe, expect, it} from 'vitest'
import {extractVisibleContent} from './visible-content'

describe('visible-content extraction', () => {
    it('extracts headings, paragraphs, lists, and table rows while excluding AI UI and hidden nodes', () => {
        document.body.innerHTML = `
            <main>
                <h1>Q4 项目总结</h1>
                <p>第一阶段核心目标已按期完成。</p>
                <ul>
                    <li>完成文件深度读写</li>
                    <li>完成原地红绿 Diff</li>
                </ul>
                <table>
                    <tr><th>模块</th><th>状态</th></tr>
                    <tr><td>后端</td><td>已上线</td></tr>
                </table>
                <div style="display: none">隐藏内容不应被采集</div>
                <div aria-hidden="true">辅助隐藏内容</div>
            </main>
            <div data-ai-assistant-ui="true">
                <p>AI 助手自己的对话内容不应被采集</p>
            </div>
        `

        const res = extractVisibleContent(document)
        expect(res.truncated).toBe(false)
        expect(res.text).toContain('# Q4 项目总结')
        expect(res.text).toContain('第一阶段核心目标已按期完成。')
        expect(res.text).toContain('- 完成文件深度读写')
        expect(res.text).toContain('模块 | 状态')
        expect(res.text).toContain('后端 | 已上线')
        expect(res.text).not.toContain('AI 助手自己的对话内容')
        expect(res.text).not.toContain('隐藏内容不应被采集')
        expect(res.text).not.toContain('辅助隐藏内容')
    })

    it('truncates long content cleanly with truncated flag', () => {
        document.body.innerHTML = `<main><p>${'测试文本内容'.repeat(200)}</p></main>`
        const res = extractVisibleContent(document, {maxChars: 250})
        expect(res.truncated).toBe(true)
        expect(res.text.length).toBeLessThanOrEqual(250)
    })
})
