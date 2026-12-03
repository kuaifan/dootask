import {beforeEach, describe, expect, it, vi} from 'vitest'
import type {Editor} from '@tiptap/core'

type Message = Record<string, unknown> & {type: string}

let messages: Message[] = []
const editor = () => window.editor as Record<string, (...args: unknown[]) => void>
const last = (type: string) => messages.filter(item => item.type === type).at(-1)

const MENTION = '<span class="mention" data-denotation-char="@" data-id="3" data-value="Tom"><span contenteditable="false"><span class="ql-mention-denotation-char">@</span>Tom</span></span>'

// jsdom 没有排版：滚动到光标处用到的几何接口给空值
const noRects = () => Object.assign([], {item: () => null}) as unknown as DOMRectList
Range.prototype.getClientRects = noRects
Range.prototype.getBoundingClientRect = () => new DOMRect()

beforeEach(async () => {
    messages = []
    document.body.innerHTML = '<div id="editor"></div>'
    window.ReactNativeWebView = {postMessage: data => messages.push(JSON.parse(data) as Message)}
    vi.resetModules()
    await import('./dialog')
})

describe('会话全屏编辑页', () => {
    it('init 后报 boot / change / ready，内容转成原生的纯文本与提及', () => {
        expect(messages[0]).toEqual({type: 'boot'})
        editor()['init']!({html: `<p>hi ${MENTION}</p>`, append: '!', placeholder: '', colors: {bg: 'white'}, chars: ['@', '/']})
        expect(last('ready')).toBeTruthy()
        expect(last('change')).toMatchObject({text: 'hi @Tom!', mentions: [{char: '@', id: 3, name: 'Tom'}], plain: true})
        expect(document.documentElement.style.getPropertyValue('--bg')).toBe('white')
    })

    it('列表转回 Quill 格式，带格式时 plain 为 false', () => {
        editor()['init']!({html: '<ol><li data-list="unchecked">a</li></ol>', chars: ['@']})
        expect(last('change')).toMatchObject({html: '<ol><li data-list="unchecked">a</li></ol>', text: 'a', plain: false})
        expect(last('state')).toEqual({type: 'state', formats: {list: 'unchecked'}})
        editor()['toggle']!('list', 'unchecked')
        expect(last('state')).toEqual({type: 'state', formats: {}})
        editor()['toggle']!('bold', true)
        expect(last('state')).toEqual({type: 'state', formats: {bold: true}})
    })

    it('输入候选符号时报查询，选中后换成提及', () => {
        editor()['init']!({html: '<p>x</p>', chars: ['@', '/']})
        const view = document.querySelector('.ProseMirror') as HTMLElement & {editor: Editor}
        view.editor.commands.insertContent(' @to')
        expect(last('query')).toEqual({type: 'query', query: {char: '@', text: 'to', atStart: false}})
        editor()['mention']!({char: '@', id: 5, name: 'Tony'})
        expect(last('change')).toMatchObject({text: 'x @Tony', mentions: [{char: '@', id: 5, name: 'Tony'}]})
        expect(last('query')).toEqual({type: 'query', query: null})
    })
})
