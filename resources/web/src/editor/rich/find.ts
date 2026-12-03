/**
 * 查找替换：在文本里找关键词（不区分大小写，不跨段落），所有匹配加 find-match、当前匹配加 find-match-current（样式见 content.css）
 * - setFind 设关键词（当前匹配取光标后的第一个），findNext / findPrev 循环切换并滚到可见处
 * - replaceCurrent 替换当前匹配并跳到下一个；replaceAll 一次替换全部（一步撤销）
 * - 状态存在编辑器自己的插件状态里，读取用 findState(editor)
 */
import {Extension, type Editor} from '@tiptap/core'
import {Plugin, PluginKey, TextSelection, type EditorState, type Transaction} from '@tiptap/pm/state'
import type {Node as PMNode} from '@tiptap/pm/model'
import {Decoration, DecorationSet} from '@tiptap/pm/view'

interface Match {
    from: number
    to: number
}

export interface FindState {
    term: string
    matches: Match[]
    /** 当前匹配的下标，没有匹配时为 -1 */
    current: number
    decorations: DecorationSet
}

const key = new PluginKey<FindState>('find')

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        find: {
            setFind: (term: string) => ReturnType
            findNext: () => ReturnType
            findPrev: () => ReturnType
            replaceCurrent: (text: string) => ReturnType
            replaceAll: (text: string) => ReturnType
        }
    }
}

function search(doc: PMNode, term: string): Match[] {
    if (!term) {
        return []
    }
    const needle = term.toLowerCase()
    const matches: Match[] = []
    doc.descendants((node, pos) => {
        if (!node.isTextblock) {
            return true
        }
        // 把段落里连续的文字拼起来找（行内图片等非文字节点处断开）
        let text = ''
        let start = pos + 1
        const flush = () => {
            const lower = text.toLowerCase()
            let index = lower.indexOf(needle)
            while (index > -1) {
                matches.push({from: start + index, to: start + index + needle.length})
                index = lower.indexOf(needle, index + needle.length)
            }
        }
        node.forEach((child, offset) => {
            if (child.isText) {
                if (!text) {
                    start = pos + 1 + offset
                }
                text += child.text
            } else {
                flush()
                text = ''
            }
        })
        flush()
        return false
    })
    return matches
}

function decorate(doc: PMNode, matches: Match[], current: number): DecorationSet {
    return DecorationSet.create(doc, matches.map((match, index) => Decoration.inline(match.from, match.to, {
        class: index === current ? 'find-match find-match-current' : 'find-match',
    })))
}

function build(doc: PMNode, term: string, current: number): FindState {
    const matches = search(doc, term)
    const index = matches.length === 0 ? -1 : Math.min(Math.max(current, 0), matches.length - 1)
    return {term, matches, current: index, decorations: decorate(doc, matches, index)}
}

const EMPTY: FindState = {term: '', matches: [], current: -1, decorations: DecorationSet.empty}

export function findState(editor: Editor): FindState {
    return key.getState(editor.state) ?? EMPTY
}

/** 把当前匹配选中并滚到可见处 */
function reveal(tr: Transaction, state: FindState): Transaction {
    const match = state.matches[state.current]
    return match ? tr.setSelection(TextSelection.create(tr.doc, match.from, match.to)).scrollIntoView() : tr
}

function move(state: EditorState, step: number, dispatch: ((tr: Transaction) => void) | undefined): boolean {
    const find = key.getState(state)
    if (!find || find.matches.length === 0) {
        return false
    }
    const current = (find.current + step + find.matches.length) % find.matches.length
    if (dispatch) {
        const next = build(state.doc, find.term, current)
        dispatch(reveal(state.tr.setMeta(key, {current}), next))
    }
    return true
}

export const Find = Extension.create({
    name: 'find',
    addProseMirrorPlugins() {
        return [new Plugin<FindState>({
            key,
            state: {
                init: () => EMPTY,
                apply(tr, value, _old, state) {
                    const meta = tr.getMeta(key) as {term?: string, current?: number} | undefined
                    if (meta) {
                        return build(state.doc, meta.term ?? value.term, meta.current ?? value.current)
                    }
                    return tr.docChanged && value.term ? build(state.doc, value.term, value.current) : value
                },
            },
            props: {
                decorations: state => key.getState(state)?.decorations,
            },
        })]
    },
    addCommands() {
        return {
            setFind: term => ({state, tr, dispatch}) => {
                if (dispatch) {
                    // 从光标处往后找第一个
                    const matches = search(state.doc, term)
                    const after = matches.findIndex(match => match.from >= state.selection.from)
                    const current = after > -1 ? after : 0
                    tr.setMeta(key, {term, current})
                    reveal(tr, build(state.doc, term, current))
                }
                return true
            },
            findNext: () => ({state, dispatch}) => move(state, 1, dispatch),
            findPrev: () => ({state, dispatch}) => move(state, -1, dispatch),
            replaceCurrent: text => ({state, tr, dispatch}) => {
                const find = key.getState(state)
                const match = find?.matches[find.current]
                if (!find || !match) {
                    return false
                }
                if (dispatch) {
                    tr.insertText(text, match.from, match.to)
                    // 替换后匹配少了一个，下标不变即指向原来的下一个
                    const next = build(tr.doc, find.term, find.current)
                    tr.setMeta(key, {current: next.current})
                    reveal(tr, next)
                }
                return true
            },
            replaceAll: text => ({state, tr, dispatch}) => {
                const find = key.getState(state)
                if (!find || find.matches.length === 0) {
                    return false
                }
                if (dispatch) {
                    // 从后往前替换，前面的位置不受影响
                    for (const match of [...find.matches].reverse()) {
                        tr.insertText(text, match.from, match.to)
                    }
                    tr.setMeta(key, {current: 0})
                }
                return true
            },
        }
    },
})
