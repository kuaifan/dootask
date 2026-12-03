import {describe, expect, it} from 'vitest'
import {htmlPlainText} from '@/ai/assistant'
import {analysisBackground, organizeMessages} from './ai'

describe('htmlPlainText', () => {
    it('块级元素换行，空白合并', () => {
        expect(htmlPlainText('<p>第一行</p><ul><li>a</li><li>b<br>c</li></ul><p>&nbsp;</p>')).toBe('第一行\na\nb\nc')
    })

    it('超长截断', () => {
        expect(htmlPlainText('<p>12345</p>', 3)).toBe('123...')
    })
})

describe('organizeMessages', () => {
    const source = {title: '周报', sign: '2026-W47', type: 'weekly' as const, content: '<p>完成登录</p>'}

    it('系统提示 → 背景 → 用户输入；有输入时背景带补充提示', () => {
        const messages = organizeMessages(source, [['human', '突出性能']])
        expect(messages.map(([role]) => role)).toEqual(['system', 'human', 'human'])
        expect(messages[0]![1]).toContain('{{SYSTEM_OPTIONAL_PROMPTS}}')
        expect(messages[1]![1]).toContain('类型：周报')
        expect(messages[1]![1]).toContain('完成登录')
        expect(messages[1]![1].endsWith('++++')).toBe(true)
    })

    it('没有输入时不带补充提示', () => {
        const messages = organizeMessages(source, [])
        expect(messages).toHaveLength(2)
        expect(messages[1]![1]).not.toContain('++++')
    })
})

describe('analysisBackground', () => {
    it('汇报信息、查看上下文、正文、历史分析', () => {
        const text = analysisBackground({
            title: '日报', type: 'daily', created_at: '2026-11-16 18:00:00', submitter: '张三', receivers: ['李四', '王五'],
            viewer: '李四', viewerRole: 'admin', content: '<p>修复问题</p>', previous: '上次的分析',
        })
        expect(text).toContain('- 接收人：李四、王五')
        expect(text).toContain('- 角色：admin')
        expect(text).toContain('## 汇报正文\n修复问题')
        expect(text).toContain('## 历史分析供参考\n上次的分析')
    })
})
