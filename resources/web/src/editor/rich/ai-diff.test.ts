import {Editor} from '@tiptap/core'
import {describe, expect, it} from 'vitest'
import {aiDiffState} from './ai-diff'
import {richEditorExtensions} from './extensions'

function createEditor(content: string) {
    return new Editor({
        content,
        extensions: richEditorExtensions(),
    })
}

describe('AiDiff Tiptap extension', () => {
    it('proposes diff without polluting persisted HTML and supports clean reject', () => {
        const editor = createEditor('<p>第一段原始文字</p><p>第二段内容</p>')
        try {
            const beforeHtml = editor.getHTML()
            // 选中"第一段原始文字"（位置 1..8）
            editor.commands.setTextSelection({from: 1, to: 8})
            expect(editor.commands.proposeAiDiff({
                id: 'd1',
                suggestedHtml: '<p>第一段润色文字</p>',
                reason: '更精炼',
            })).toBe(true)

            const state = aiDiffState(editor)
            expect(state.items).toHaveLength(1)
            expect(state.items[0]?.suggestedText).toBe('第一段润色文字')
            // 待审阅态绝不污染存储 HTML
            expect(editor.getHTML()).toBe(beforeHtml)
            expect(editor.getHTML()).not.toContain('ai-diff')

            // 拒绝后零改动
            expect(editor.commands.rejectAiDiff('d1')).toBe(true)
            expect(aiDiffState(editor).items).toHaveLength(0)
            expect(editor.getHTML()).toBe(beforeHtml)
        } finally {
            editor.destroy()
        }
    })

    it('accepts suggestion with TinyMCE-compatible HTML and supports Ctrl+Z undo', () => {
        const editor = createEditor('<p>原始句子</p>')
        try {
            editor.commands.setTextSelection({from: 1, to: 5})
            editor.commands.proposeAiDiff({
                id: 'd-accept',
                suggestedHtml: '<p><u>重点</u>内容</p>',
            })
            expect(editor.commands.acceptAiDiff('d-accept')).toBe(true)
            expect(aiDiffState(editor).items).toHaveLength(0)
            // 下划线经 Schema 规范为 TinyMCE 兼容 span
            expect(editor.getHTML()).toContain('<span style="text-decoration: underline;">重点</span>')

            // 支持原生撤销
            expect(editor.commands.undo()).toBe(true)
            expect(editor.getHTML()).toBe('<p>原始句子</p>')
        } finally {
            editor.destroy()
        }
    })

    it('remaps remaining ranges on partial accept and accepts multiple diffs cleanly via acceptAllAiDiffs', () => {
        const editor = createEditor('<p>AAA</p><p>BBB</p>')
        try {
            // 第一段 AAA: 1..4，第二段 BBB: 6..9
            editor.commands.setAiDiffs([
                {id: 'first', from: 1, to: 4, suggestedHtml: '<p>AAAAAA_LONG</p>'},
                {id: 'second', from: 6, to: 9, suggestedHtml: '<p>CCC</p>'},
            ])
            expect(aiDiffState(editor).items).toHaveLength(2)

            // 先接受前一段变长内容，后一段区间应自动右移重映射
            expect(editor.commands.acceptAiDiff('first')).toBe(true)
            expect(aiDiffState(editor).items).toHaveLength(1)
            expect(editor.commands.acceptAllAiDiffs()).toBe(true)
            expect(aiDiffState(editor).items).toHaveLength(0)
            expect(editor.getHTML()).toBe('<p>AAAAAA_LONG</p><p>CCC</p>')
        } finally {
            editor.destroy()
        }
    })
})
