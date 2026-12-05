import {describe, expect, it} from 'vitest'
import {
    activeSelectionFor, applyActiveEditorDraft, applyActiveEditorDraftAsync, execActiveOfficeAction,
    getActiveEditorState, getActiveEditorStateAsync, notifyEditorSelectionChange, registerActiveEditor,
} from './editor-bridge'
import {pageContextLabel, pageContextPayload, type PageContext} from './page-context'

describe('editor-bridge', () => {
    it('returns inactive when no editor is registered', () => {
        expect(getActiveEditorState()).toEqual({active: false})
    })

    it('resolves topmost matching editor and cleans up on unregister', () => {
        let draft = '初始内容'
        let dirty = false

        const unregisterFile = registerActiveEditor({
            entityType: 'file',
            entityId: () => 42,
            fileType: () => 'document',
            getState: () => ({
                readonly: false,
                dirty,
                selection: {text: '初始'},
                draft_excerpt: dirty ? draft : undefined,
            }),
            applyDraft: ({content, mode}) => {
                draft = mode === 'append' ? `${draft}\n${content}` : content
                dirty = true
                return {applied: true, dirty}
            },
        })

        const unregisterReport = registerActiveEditor({
            entityType: 'report',
            entityId: () => 7,
            getState: () => ({readonly: false, dirty: false}),
        })

        // 默认取栈顶（report #7）
        expect(getActiveEditorState()).toMatchObject({
            active: true,
            entity_type: 'report',
            entity_id: 7,
        })

        // 按 entity_type + entity_id 精准定位到 file #42
        expect(getActiveEditorState({entity_type: 'file', entity_id: 42})).toMatchObject({
            active: true,
            entity_type: 'file',
            entity_id: 42,
            file_type: 'document',
            dirty: false,
            selection: {text: '初始'},
        })

        // 写入编辑器草稿（不落盘）
        const applied = applyActiveEditorDraft({
            entity_type: 'file',
            entity_id: 42,
            content: '追加段落',
            mode: 'append',
        })
        expect(applied).toEqual({applied: true, dirty: true, entity_type: 'file', entity_id: 42})
        expect(getActiveEditorState({entity_type: 'file', entity_id: 42})).toMatchObject({
            dirty: true,
            draft_excerpt: '初始内容\n追加段落',
        })

        unregisterReport()
        unregisterFile()
        expect(getActiveEditorState()).toEqual({active: false})
    })

    it('throws when applying draft to unsupported or missing editor', () => {
        expect(() => applyActiveEditorDraft({content: 'x'})).toThrow('当前没有匹配的活动编辑器')

        const unregister = registerActiveEditor({
            entityType: 'file',
            entityId: () => 99,
            fileType: () => 'word',
            getState: () => ({readonly: false, dirty: false}),
        })
        try {
            expect(() => applyActiveEditorDraft({entity_type: 'file', entity_id: 99, content: 'x'})).toThrow('当前编辑器不支持直接写入草稿')
        } finally {
            unregister()
        }
    })

    it('exposes active selection reactively and attaches selection to pageContext label & payload', () => {
        let selected = '需要润色的一段话'
        const unregister = registerActiveEditor({
            entityType: 'file',
            entityId: () => 88,
            fileType: () => 'document',
            getState: () => ({
                readonly: false,
                dirty: false,
                selection: selected ? {text: selected} : undefined,
            }),
        })
        try {
            const sel = activeSelectionFor('file', 88)
            expect(sel).toEqual({text: '需要润色的一段话', chars: 8})

            const ctx: PageContext = {
                key: 'file:88',
                pageLabel: '文件页',
                entity: {type: 'file', id: 88, name: '产品方案'},
                selection: sel!,
            }
            expect(pageContextLabel(ctx)).toBe('产品方案 · 已选中 8 字')
            expect(pageContextPayload(ctx)).toEqual({
                items: [{type: 'file', id: 88, title: '产品方案', selection: '需要润色的一段话'}],
            })

            selected = ''
            notifyEditorSelectionChange()
            expect(activeSelectionFor('file', 88)).toBeNull()
        } finally {
            unregister()
        }
    })

    it('supports async live Office state, async draft apply, and execActiveOfficeAction', async () => {
        const calls: {cmd: string, params?: Record<string, unknown>}[] = []
        const unregister = registerActiveEditor({
            entityType: 'file',
            entityId: () => 501,
            fileType: () => 'excel',
            getState: () => ({readonly: false, dirty: false}),
            getLiveState: async () => ({
                office_bridge_ready: true,
                selection: {text: '[Sheet1!A1:B3]\n品名\t金额', label: 'Sheet1!A1:B3', range: 'A1:B3', sheet: 'Sheet1'},
                visible_excerpt: '[Sheet1!A1:B3]\n品名\t金额\nA\t100',
                office_meta: {sheet: 'Sheet1', used_range: 'A1:B3'},
            }),
            applyDraft: async ({content, mode}) => ({applied: content.length > 0 && mode === 'replace_selection', dirty: false}),
            execOfficeAction: async (cmd, params) => {
                calls.push({cmd, params})
                return {applied: true, range: 'A1:B3'}
            },
        })
        try {
            const state = await getActiveEditorStateAsync({entity_type: 'file', entity_id: 501})
            expect(state).toMatchObject({
                active: true,
                entity_id: 501,
                file_type: 'excel',
                office_bridge_ready: true,
                selection: {label: 'Sheet1!A1:B3', range: 'A1:B3', sheet: 'Sheet1'},
                office_meta: {sheet: 'Sheet1', used_range: 'A1:B3'},
            })

            const draftRes = await applyActiveEditorDraftAsync({
                entity_type: 'file',
                entity_id: 501,
                content: '已更新',
                mode: 'replace_selection',
            })
            expect(draftRes).toEqual({applied: true, dirty: false, entity_type: 'file', entity_id: 501})

            const execRes = await execActiveOfficeAction({
                entity_id: 501,
                cmd: 'excel_format_table',
                params: {scheme: 'blue'},
            })
            expect(execRes).toEqual({
                applied: true,
                range: 'A1:B3',
                cmd: 'excel_format_table',
                entity_type: 'file',
                entity_id: 501,
            })
            expect(calls).toEqual([{cmd: 'excel_format_table', params: {scheme: 'blue'}}])
        } finally {
            unregister()
        }
    })
})
