import {afterEach, describe, expect, it} from 'vitest'
import {Editor} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import {TaskItem, TaskList} from '@tiptap/extension-list'
import {toEditorHtml, toMessageHtml} from './format'
import {ChatMention} from './mention'

const QUILL_MENTION = '<span class="mention" data-denotation-char="@" data-id="3" data-value="张三"><span contenteditable="false"><span class="ql-mention-denotation-char">@</span>张三</span></span>'

let editor: Editor | null = null
const createEditor = (content: string) => {
    editor = new Editor({
        extensions: [
            StarterKit.configure({heading: false, codeBlock: false, code: false, horizontalRule: false}),
            TaskList,
            TaskItem.configure({nested: true}),
            ChatMention,
        ],
        content,
    })
    return editor
}

afterEach(() => {
    editor?.destroy()
    editor = null
})

describe('toMessageHtml', () => {
    it('列表摊平成 Quill 的 data-list 格式', () => {
        expect(toMessageHtml('<ul><li><p>a</p></li><li><p>b</p><ol><li><p>c</p></li></ol></li></ul>'))
            .toBe('<ol><li data-list="bullet">a</li><li data-list="bullet">b</li><li data-list="ordered">c</li></ol>')
        expect(toMessageHtml('<ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox"></label><div><p>x</p></div></li><li data-type="taskItem" data-checked="false"><label></label><div><p>y</p></div></li></ul>'))
            .toBe('<ol><li data-list="checked">x</li><li data-list="unchecked">y</li></ol>')
    })

    it('引用拆成每行一个 blockquote', () => {
        expect(toMessageHtml('<p>前</p><blockquote><p>a</p><p><strong>b</strong></p></blockquote>'))
            .toBe('<p>前</p><blockquote>a</blockquote><blockquote><strong>b</strong></blockquote>')
    })

    it('列表项里的文字与行内格式原样相连', () => {
        expect(toMessageHtml('<ul><li><p>a<strong>b</strong> c<a href="u">d</a></p></li></ul>'))
            .toBe('<ol><li data-list="bullet">a<strong>b</strong> c<a href="u">d</a></li></ol>')
    })

    it('文本里的尖括号保持转义', () => {
        expect(toMessageHtml('<ul><li><p>a &lt;b&gt; &amp;</p></li></ul>'))
            .toBe('<ol><li data-list="bullet">a &lt;b&gt; &amp;</li></ol>')
    })
})

describe('toEditorHtml', () => {
    it('data-list 拆回不同类型的列表', () => {
        expect(toEditorHtml('<ol><li data-list="bullet">a</li><li data-list="ordered">b</li><li data-list="checked">c</li><li data-list="unchecked">d</li></ol>'))
            .toBe('<ul><li><p>a</p></li></ul><ol><li><p>b</p></li></ol><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>c</p></li><li data-type="taskItem" data-checked="false"><p>d</p></li></ul>')
    })

    it('相邻引用合成一个，去掉 Quill 界面元素和图片尺寸', () => {
        expect(toEditorHtml('<blockquote>a</blockquote><blockquote>b</blockquote><p>c<span class="ql-ui"></span><img src="x.png" width="10" height="10"></p>'))
            .toBe('<blockquote><p>a</p><p>b</p></blockquote><p>c<img src="x.png"></p>')
    })

    it('经编辑器往返后格式不变', () => {
        const html = '<ol><li data-list="bullet">a</li><li data-list="checked">b</li></ol><blockquote>q1</blockquote><blockquote>q2</blockquote>'
        expect(toMessageHtml(createEditor(toEditorHtml(html)).getHTML())).toBe(html)
    })
})

describe('ChatMention', () => {
    it('Quill 格式往返不变', () => {
        expect(createEditor(`<p>你好 ${QUILL_MENTION}</p>`).getHTML()).toBe(`<p>你好 ${QUILL_MENTION}</p>`)
    })

    it('认渲染后的消息格式', () => {
        const html = createEditor('<p><span class="mention user" data-id="3">@张三</span> <span class="mention task" data-id="9">#任务</span> <a class="mention file" href="https://x/single/file/abc">~文件</a></p>').getHTML()
        expect(html).toContain(QUILL_MENTION)
        expect(html).toContain('data-denotation-char="#" data-id="9" data-value="任务"')
        expect(html).toContain('data-denotation-char="~" data-id="https://x/single/file/abc" data-value="文件"')
    })

    it('纯文本是提及字符加名字', () => {
        expect(createEditor(`<p>${QUILL_MENTION}</p>`).getText()).toBe('@张三')
    })
})
