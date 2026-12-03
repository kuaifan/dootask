import {beforeEach, describe, expect, it, vi} from 'vitest'

type Message = Record<string, unknown> & {type: string}

let messages: Message[] = []
const editor = () => window.editor as Record<string, (...args: unknown[]) => void>
const last = (type: string) => messages.filter(item => item.type === type).at(-1)

// jsdom 没有排版：滚动到光标处用到的几何接口给空值
const noRects = () => Object.assign([], {item: () => null}) as unknown as DOMRectList
Range.prototype.getClientRects = noRects
Range.prototype.getBoundingClientRect = () => new DOMRect()

beforeEach(async () => {
    messages = []
    document.body.innerHTML = '<div id="editor"></div>'
    window.ReactNativeWebView = {postMessage: data => messages.push(JSON.parse(data) as Message)}
    vi.resetModules()
    await import('./task')
})

describe('任务描述编辑页', () => {
    it('读写旧版清单格式，改动后报 dirty，getContent 回内容', () => {
        editor()['init']!({html: '<p>a</p><ul class="tox-checklist"><li class="tox-checklist--checked">x</li></ul>', placeholder: '', colors: {}})
        expect(last('ready')).toBeTruthy()
        expect(last('state')).toMatchObject({formats: {checklist: true, heading: false}})
        editor()['command']!('bold')
        editor()['insertImage']!('data:image/png;base64,AA==')
        expect(last('change')).toEqual({type: 'change', dirty: true})
        editor()['getContent']!()
        expect(last('content')).toEqual({type: 'content', html: '<p>a</p><ul class="tox-checklist"><li class="tox-checklist--checked"><p>x<img src="data:image/png;base64,AA=="></p></li></ul>'})
    })

    it('blur 后报 blurred', () => {
        editor()['init']!({html: '', colors: {}})
        editor()['blur']!()
        expect(last('blurred')).toEqual({type: 'blurred'})
    })
})
