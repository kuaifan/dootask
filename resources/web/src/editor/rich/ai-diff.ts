/**
 * AI 原地红绿 Diff 审阅扩展（纯开源 ProseMirror Plugin + DecorationSet，不污染存储 HTML）
 * - 待审阅变更仅存在 Plugin State 中：editor.getHTML() 永远保持 100% 干净的 TinyMCE 兼容 HTML
 * - 原文区间标红加删除线（ai-diff-del），建议文本以 Decoration.widget 紧跟在区间后（ai-diff-add + 接受/拒绝按钮）
 * - 接受时通过 Tiptap Schema 写入文档，输出 HTML 100% 兼容旧版 TinyMCE，且可原生 Ctrl+Z 撤销
 * - 文档发生其他编辑时通过 tr.mapping 自动重映射区间位置，失效区间自动丢弃
 */
import {Extension, type Editor} from '@tiptap/core'
import {DOMParser as PMDOMParser, type Node as PMNode, type Schema} from '@tiptap/pm/model'
import {Plugin, PluginKey, type Transaction} from '@tiptap/pm/state'
import {Decoration, DecorationSet, type EditorView} from '@tiptap/pm/view'

export interface AiDiffItem {
    id: string
    from: number
    to: number
    /** 建议替换的 HTML（或纯文本），接受时经 Tiptap Schema 解析写入 */
    suggestedHtml: string
    /** 预览用纯文本（安全渲染，防止 widget 注入） */
    suggestedText: string
    /** 可选修改原因 */
    reason?: string
}

export interface AiDiffProposal {
    id?: string
    from?: number
    to?: number
    suggestedHtml: string
    reason?: string
}

export interface AiDiffState {
    items: AiDiffItem[]
    decorations: DecorationSet
}

interface AiDiffMeta {
    type: 'set' | 'add' | 'remove' | 'clear'
    items?: AiDiffItem[]
    item?: AiDiffItem
    id?: string
}

const key = new PluginKey<AiDiffState>('aiDiff')
let seq = 0

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        aiDiff: {
            /** 整体设置待审阅列表 */
            setAiDiffs: (items: AiDiffProposal[]) => ReturnType
            /** 新增一条待审阅建议（缺省 from/to 时取当前选区，无选区时取全文） */
            proposeAiDiff: (proposal: AiDiffProposal) => ReturnType
            /** 接受指定 ID 的建议并写入文档（可 Ctrl+Z 撤销） */
            acceptAiDiff: (id: string) => ReturnType
            /** 拒绝指定 ID 的建议（零文档改动） */
            rejectAiDiff: (id: string) => ReturnType
            /** 按位置倒序接受全部建议 */
            acceptAllAiDiffs: () => ReturnType
            /** 清空全部待审阅建议 */
            rejectAllAiDiffs: () => ReturnType
        }
    }
}

/** 从 HTML 字符串提取纯文本预览，避免在 widget DOM 中直接 innerHTML */
export function htmlToPlainPreview(html: string): string {
    const trimmed = html.trim()
    if (!trimmed) {
        return ''
    }
    if (typeof document === 'undefined') {
        return trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
    }
    const container = document.createElement('div')
    container.innerHTML = trimmed
    return (container.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** 用当前 Tiptap Schema 将 HTML 解析为 ProseMirror Slice，确保输出 100% 兼容 TinyMCE */
function parseHtmlToSlice(schema: Schema, html: string) {
    const container = document.createElement('div')
    container.innerHTML = html
    return PMDOMParser.fromSchema(schema).parseSlice(container)
}

function clampItem(doc: PMNode, item: AiDiffItem): AiDiffItem | null {
    const maxPos = doc.content.size
    const from = Math.max(0, Math.min(item.from, maxPos))
    const to = Math.max(from, Math.min(item.to, maxPos))
    if (from === to && !item.suggestedHtml.trim()) {
        return null
    }
    return {...item, from, to}
}

function createWidget(item: AiDiffItem, view: EditorView, editor: Editor): HTMLElement {
    const wrapper = document.createElement('span')
    wrapper.className = 'ai-diff-widget'
    wrapper.setAttribute('contenteditable', 'false')
    wrapper.dataset.diffId = item.id

    if (item.suggestedText) {
        const added = document.createElement('span')
        added.className = 'ai-diff-add'
        added.textContent = item.suggestedText
        if (item.reason) {
            added.title = item.reason
        }
        wrapper.appendChild(added)
    }

    const actions = document.createElement('span')
    actions.className = 'ai-diff-actions'

    const acceptBtn = document.createElement('button')
    acceptBtn.type = 'button'
    acceptBtn.className = 'ai-diff-btn ai-diff-btn-accept'
    acceptBtn.textContent = '✓'
    acceptBtn.setAttribute('aria-label', 'Accept')
    acceptBtn.addEventListener('mousedown', event => {
        event.preventDefault()
        event.stopPropagation()
        editor.commands.acceptAiDiff(item.id)
        view.focus()
    })

    const rejectBtn = document.createElement('button')
    rejectBtn.type = 'button'
    rejectBtn.className = 'ai-diff-btn ai-diff-btn-reject'
    rejectBtn.textContent = '✕'
    rejectBtn.setAttribute('aria-label', 'Reject')
    rejectBtn.addEventListener('mousedown', event => {
        event.preventDefault()
        event.stopPropagation()
        editor.commands.rejectAiDiff(item.id)
        view.focus()
    })

    actions.appendChild(acceptBtn)
    actions.appendChild(rejectBtn)
    wrapper.appendChild(actions)
    return wrapper
}

function buildDecorations(doc: PMNode, items: AiDiffItem[], editor: Editor): DecorationSet {
    if (items.length === 0) {
        return DecorationSet.empty
    }
    const decorations: Decoration[] = []
    for (const item of items) {
        if (item.from < item.to) {
            decorations.push(Decoration.inline(item.from, item.to, {class: 'ai-diff-del'}))
        }
        decorations.push(Decoration.widget(
            item.to,
            view => createWidget(item, view, editor),
            {side: 1, key: `ai-diff-${item.id}`},
        ))
    }
    return DecorationSet.create(doc, decorations)
}

function makeState(doc: PMNode, items: AiDiffItem[], editor: Editor): AiDiffState {
    const valid = items
        .map(item => clampItem(doc, item))
        .filter((item): item is AiDiffItem => item !== null)
    return {
        items: valid,
        decorations: buildDecorations(doc, valid, editor),
    }
}

const EMPTY: AiDiffState = {items: [], decorations: DecorationSet.empty}

export function aiDiffState(editor: Editor): AiDiffState {
    return key.getState(editor.state) ?? EMPTY
}

function normalizeProposal(doc: PMNode, selection: {from: number, to: number}, proposal: AiDiffProposal): AiDiffItem {
    const hasSelection = selection.from !== selection.to
    const from = proposal.from ?? (hasSelection ? selection.from : 0)
    const to = proposal.to ?? (hasSelection ? selection.to : doc.content.size)
    return {
        id: proposal.id || `diff_${++seq}`,
        from,
        to,
        suggestedHtml: proposal.suggestedHtml,
        suggestedText: htmlToPlainPreview(proposal.suggestedHtml),
        reason: proposal.reason,
    }
}

function applySingleItem(tr: Transaction, schema: Schema, item: AiDiffItem): void {
    const from = Math.max(0, Math.min(item.from, tr.doc.content.size))
    const to = Math.max(from, Math.min(item.to, tr.doc.content.size))
    if (!item.suggestedHtml.trim()) {
        if (from < to) {
            tr.delete(from, to)
        }
        return
    }
    const slice = parseHtmlToSlice(schema, item.suggestedHtml)
    tr.replaceRange(from, to, slice)
}

export const AiDiff = Extension.create({
    name: 'aiDiff',

    addProseMirrorPlugins() {
        const editor = this.editor
        return [new Plugin<AiDiffState>({
            key,
            state: {
                init: () => EMPTY,
                apply(tr, value) {
                    const meta = tr.getMeta(key) as AiDiffMeta | undefined
                    if (meta) {
                        switch (meta.type) {
                            case 'clear':
                                return EMPTY
                            case 'set':
                                return makeState(tr.doc, meta.items ?? [], editor)
                            case 'add':
                                return makeState(tr.doc, meta.item ? [...value.items, meta.item] : value.items, editor)
                            case 'remove':
                                return makeState(tr.doc, value.items.filter(item => item.id !== meta.id), editor)
                        }
                    }
                    if (!tr.docChanged || value.items.length === 0) {
                        return value
                    }
                    // 外部或手动编辑导致文档变化时，自动重映射每个待审阅区间
                    const remapped: AiDiffItem[] = []
                    for (const item of value.items) {
                        const from = tr.mapping.map(item.from, 1)
                        const to = tr.mapping.map(item.to, -1)
                        if (from <= to) {
                            remapped.push({...item, from, to})
                        }
                    }
                    return makeState(tr.doc, remapped, editor)
                },
            },
            props: {
                decorations(state) {
                    return key.getState(state)?.decorations ?? DecorationSet.empty
                },
            },
        })]
    },

    addCommands() {
        return {
            setAiDiffs: proposals => ({state, dispatch}) => {
                const items = proposals.map(p => normalizeProposal(state.doc, state.selection, p))
                if (dispatch) {
                    dispatch(state.tr.setMeta(key, {type: 'set', items} satisfies AiDiffMeta))
                }
                return true
            },
            proposeAiDiff: proposal => ({state, dispatch}) => {
                const item = normalizeProposal(state.doc, state.selection, proposal)
                if (dispatch) {
                    dispatch(state.tr.setMeta(key, {type: 'add', item} satisfies AiDiffMeta))
                }
                return true
            },
            acceptAiDiff: id => ({state, dispatch}) => {
                const current = key.getState(state)
                const item = current?.items.find(entry => entry.id === id)
                if (!item) {
                    return false
                }
                if (dispatch) {
                    const tr = state.tr
                    const remaining = current!.items.filter(entry => entry.id !== id)
                    applySingleItem(tr, state.schema, item)
                    // 剩余项的区间按本次替换的 mapping 重映射
                    const mappedRemaining = remaining
                        .map(entry => ({
                            ...entry,
                            from: tr.mapping.map(entry.from, 1),
                            to: tr.mapping.map(entry.to, -1),
                        }))
                        .filter(entry => entry.from <= entry.to)
                    tr.setMeta(key, {type: 'set', items: mappedRemaining} satisfies AiDiffMeta)
                    dispatch(tr)
                }
                return true
            },
            rejectAiDiff: id => ({state, dispatch}) => {
                const current = key.getState(state)
                if (!current?.items.some(entry => entry.id === id)) {
                    return false
                }
                if (dispatch) {
                    dispatch(state.tr.setMeta(key, {type: 'remove', id} satisfies AiDiffMeta))
                }
                return true
            },
            acceptAllAiDiffs: () => ({state, dispatch}) => {
                const current = key.getState(state)
                if (!current || current.items.length === 0) {
                    return false
                }
                if (dispatch) {
                    const tr = state.tr
                    // 按位置从后往前替换，避免前面的位移影响后面的区间
                    const ordered = [...current.items].sort((a, b) => b.from - a.from || b.to - a.to)
                    for (const item of ordered) {
                        applySingleItem(tr, state.schema, item)
                    }
                    tr.setMeta(key, {type: 'clear'} satisfies AiDiffMeta)
                    dispatch(tr)
                }
                return true
            },
            rejectAllAiDiffs: () => ({state, dispatch}) => {
                const current = key.getState(state)
                if (!current || current.items.length === 0) {
                    return false
                }
                if (dispatch) {
                    dispatch(state.tr.setMeta(key, {type: 'clear'} satisfies AiDiffMeta))
                }
                return true
            },
        }
    },
})
