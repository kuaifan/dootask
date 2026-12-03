import {Editor} from '@tiptap/core'
import {afterEach, describe, expect, it} from 'vitest'
import {richEditorExtensions} from './extensions'
import {findState} from './find'
import {parseVideoInput} from './video'

let editor: Editor | undefined

function create(html: string): Editor {
    editor = new Editor({content: html, extensions: richEditorExtensions()})
    return editor
}

function roundTrip(html: string): string {
    return create(html).getHTML()
}

afterEach(() => editor?.destroy())

describe('富文本 schema（与旧版 TinyMCE 的 HTML 兼容）', () => {
    it('表格保留边框与宽度', () => {
        const html = roundTrip('<table border="1" style="border-collapse: collapse; width: 100%;"><tbody><tr><td>a</td><td>b</td></tr></tbody></table>')
        expect(html).toContain('<table border="1" style="border-collapse: collapse; width: 100%;')
        expect(html).toContain('<td><p>a</p></td><td><p>b</p></td>')
    })

    it('对齐写成 text-align', () => {
        expect(roundTrip('<h2 style="text-align: center;">t</h2><p style="text-align: right;">r</p>'))
            .toBe('<h2 style="text-align: center;">t</h2><p style="text-align: right;">r</p>')
    })

    it('缩进写成 padding-left，每级 40px', () => {
        expect(roundTrip('<p style="padding-left: 80px;">i</p>')).toBe('<p style="padding-left: 80px;">i</p>')
    })

    it('缩进命令：段落加一级、减一级', () => {
        const e = create('<p>i</p>')
        e.commands.indent()
        e.commands.indent()
        expect(e.getHTML()).toBe('<p style="padding-left: 80px;">i</p>')
        e.commands.outdent()
        expect(e.getHTML()).toBe('<p style="padding-left: 40px;">i</p>')
    })

    it('引用、删除线、分隔线', () => {
        expect(roundTrip('<blockquote><p>q</p></blockquote><p><s>s</s></p><hr>'))
            .toBe('<blockquote><p>q</p></blockquote><p><s>s</s></p><hr>')
    })

    it('视频文件与嵌入代码', () => {
        expect(roundTrip('<p><video controls="controls" width="300"><source src="https://x.com/a.mp4"></video></p>'))
            .toBe('<p><video controls="controls" width="300"><source src="https://x.com/a.mp4"></video></p>')
        expect(roundTrip('<p><iframe src="https://v.com/e/1" width="560" height="314"></iframe></p>'))
            .toBe('<p><iframe src="https://v.com/e/1" width="560" height="314" allowfullscreen="allowfullscreen" frameborder="0"></iframe></p>')
    })

    it('视频地址不是 http(s) / 站内路径的丢掉', () => {
        expect(roundTrip('<p><iframe src="javascript:alert(1)"></iframe><video src="javascript:x"></video>x</p>')).toBe('<p>x</p>')
    })
})

describe('插入视频的输入', () => {
    it('地址当视频文件，嵌入代码取 iframe', () => {
        expect(parseVideoInput(' https://x.com/a.mp4 ')).toEqual({kind: 'video', src: 'https://x.com/a.mp4'})
        expect(parseVideoInput('<iframe src="//v.com/e/1" width="640" height="360"></iframe>'))
            .toEqual({kind: 'iframe', src: '//v.com/e/1', width: '640', height: '360'})
    })

    it('不安全或空的输入返回 null', () => {
        expect(parseVideoInput('')).toBeNull()
        expect(parseVideoInput('javascript:alert(1)')).toBeNull()
        expect(parseVideoInput('<iframe src="data:text/html,x"></iframe>')).toBeNull()
    })
})

describe('查找替换', () => {
    it('不分大小写，跨文字节点匹配，可前后切换', () => {
        const e = create('<p>Ab <strong>a</strong>b ab</p><p>AB</p>')
        e.commands.setTextSelection(1)
        e.commands.setFind('ab')
        expect(findState(e).matches).toHaveLength(4)
        expect(findState(e).current).toBe(0)
        e.commands.findNext()
        expect(findState(e).current).toBe(1)
        e.commands.findPrev()
        e.commands.findPrev()
        expect(findState(e).current).toBe(3)
    })

    it('替换当前、全部替换', () => {
        const e = create('<p>ab ab ab</p>')
        e.commands.setTextSelection(1)
        e.commands.setFind('ab')
        e.commands.replaceCurrent('x')
        expect(e.getHTML()).toBe('<p>x ab ab</p>')
        expect(findState(e).matches).toHaveLength(2)
        e.commands.replaceAll('yy')
        expect(e.getHTML()).toBe('<p>x yy yy</p>')
        expect(findState(e).matches).toHaveLength(0)
    })

    it('清空查找词去掉高亮', () => {
        const e = create('<p>ab</p>')
        e.commands.setFind('ab')
        e.commands.setFind('')
        expect(findState(e).matches).toHaveLength(0)
    })
})
