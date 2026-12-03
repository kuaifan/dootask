/**
 * App 原生全屏编辑页（会话输入，见 bridge.md「全屏编辑页」）：与网页输入框同一套格式（dialog/input/schema.ts），发出的 HTML 一致
 * - 只负责编辑，工具栏、候选、链接输入由原生提供
 * - 格式名沿用旧版（bold / strike / italic / underline / blockquote / list / link），App 不用改
 *
 * 页面 → 原生：
 *   {type: 'boot'}                                         脚本就绪，等原生 init
 *   {type: 'ready'}                                        init 完成并已聚焦
 *   {type: 'change', html, text, mentions, plain}          内容变化；plain 为没有格式（可放回原生输入栏）
 *   {type: 'state', formats}                               光标处的格式
 *   {type: 'query', query: {char, text, atStart} | null}   光标前正在输入的候选查询；atStart 为符号前没有内容
 * 原生 → 页面（window.editor）：init、theme、toggle、link、unlink、mention、replaceQuery、focus
 */
import {Editor, type Range} from '@tiptap/core'
import type {Node as PmNode} from '@tiptap/pm/model'
import {Placeholder} from '@tiptap/extensions'
import type {SuggestionOptions, SuggestionProps} from '@tiptap/suggestion'
import {toEditorHtml, toMessageHtml} from '@/dialog/input/format'
import {ChatMention, type MentionAttrs} from '@/dialog/input/mention'
import {chatSchema} from '@/dialog/input/schema'
import {applyTheme, boot, post} from './bridge'
import css from './dialog.css?inline'

interface InitOptions {
    /** 初始内容（网页输入框格式） */
    html?: string
    /** 放在末尾的文字（原生输入栏是富文本时插入的表情、语音转的文字等） */
    append?: string
    placeholder?: string
    colors?: Record<string, string>
    /** 可用的候选符号（含 /） */
    chars?: string[]
}

interface Mention {
    char: string
    id: number | string
    name: string
}

const MARKS = ['bold', 'strike', 'italic', 'underline'] as const

let editor: Editor | null = null
let query: {char: string, range: Range} | null = null
let lastQuery = ''
let lastState = ''

/** 纯文本（提及为「符号 + 名称」、每段一行）、提及列表，以及是否只有段落、文字与提及 */
function snapshot() {
    const lines: string[] = []
    const mentions: Mention[] = []
    let plain = true
    const lineOf = (block: PmNode) => {
        let line = ''
        block.forEach(node => {
            if (node.isText) {
                line += node.text ?? ''
                plain &&= node.marks.length === 0
            } else if (node.type.name === 'mention') {
                const {id, label, mentionSuggestionChar: char} = node.attrs as MentionAttrs
                line += char + label
                mentions.push({char, id: /^\d+$/.test(id) ? Number(id) : id, name: label})
            } else {
                plain = false
            }
        })
        return line
    }
    editor!.state.doc.descendants(node => {
        if (node.isTextblock) {
            plain &&= node.type.name === 'paragraph'
            lines.push(lineOf(node))
            return false
        }
        plain = false
        return true
    })
    return {text: lines.join('\n').replace(/\s+$/, ''), mentions, plain}
}

function reportChange() {
    post({type: 'change', html: toMessageHtml(editor!.getHTML()), ...snapshot()})
}

function formats(): Record<string, unknown> {
    const active: Record<string, unknown> = {}
    for (const name of MARKS) {
        if (editor!.isActive(name)) {
            active[name] = true
        }
    }
    if (editor!.isActive('blockquote')) {
        active['blockquote'] = true
    }
    if (editor!.isActive('taskItem')) {
        active['list'] = editor!.getAttributes('taskItem')['checked'] ? 'checked' : 'unchecked'
    } else if (editor!.isActive('orderedList')) {
        active['list'] = 'ordered'
    } else if (editor!.isActive('bulletList')) {
        active['list'] = 'bullet'
    }
    if (editor!.isActive('link')) {
        active['link'] = editor!.getAttributes('link')['href'] ?? true
    }
    return active
}

function reportState() {
    const value = formats()
    const key = JSON.stringify(value)
    if (key !== lastState) {
        lastState = key
        post({type: 'state', formats: value})
    }
}

function reportQuery(props: SuggestionProps | null) {
    query = props ? {char: props.text.charAt(0), range: props.range} : null
    const key = props ? props.text : ''
    if (key === lastQuery) {
        return
    }
    lastQuery = key
    post({
        type: 'query',
        query: props && {
            char: query!.char,
            text: props.query,
            atStart: !editor!.state.doc.textBetween(0, props.range.from, '\n', '￼').trim(),
        },
    })
}

/** 候选列表由原生显示：这里只把查询报给原生 */
function suggestion(char: string): Omit<SuggestionOptions, 'editor'> {
    return {
        char,
        items: () => [],
        render: () => ({
            onStart: reportQuery,
            onUpdate: reportQuery,
            onExit: () => reportQuery(null),
        }),
    }
}

function init({html, append, placeholder, colors, chars}: InitOptions) {
    applyTheme(colors)
    editor = new Editor({
        element: document.getElementById('editor')!,
        content: toEditorHtml(html ?? ''),
        extensions: [
            ...chatSchema(),
            Placeholder.configure({placeholder: placeholder ?? ''}),
            ChatMention.configure({suggestions: (chars ?? []).map(suggestion)}),
        ],
    })
    if (append) {
        editor.chain().focus('end').insertContent(append).run()
    }
    editor.on('update', reportChange)
    editor.on('transaction', reportState)
    // 键盘弹出、工具栏收起时页面高度变化，光标保持可见
    window.addEventListener('resize', () => editor?.commands.scrollIntoView())
    reportChange()
    editor.commands.focus('end')
    post({type: 'ready'})
}

/** 有选中文字时作用于选中部分，没有时作用于接着输入的文字（引用、列表作用于所在行） */
function toggle(name: string, value: unknown) {
    const chain = editor!.chain().focus()
    switch (name) {
        case 'bold':
            chain.toggleBold()
            break
        case 'strike':
            chain.toggleStrike()
            break
        case 'italic':
            chain.toggleItalic()
            break
        case 'underline':
            chain.toggleUnderline()
            break
        case 'blockquote':
            chain.toggleBlockquote()
            break
        case 'list':
            if (value === 'ordered') {
                chain.toggleOrderedList()
            } else if (value === 'bullet') {
                chain.toggleBulletList()
            } else {
                chain.toggleTaskList()
            }
            break
    }
    chain.run()
}

/** 选中文字时加上链接，否则在光标处插入地址作为链接文字 */
function link(url: string) {
    const chain = editor!.chain().focus()
    if (editor!.state.selection.empty) {
        chain.insertContent({type: 'text', text: url, marks: [{type: 'link', attrs: {href: url}}]})
    } else {
        chain.setLink({href: url})
    }
    chain.run()
}

/** 去掉选中文字或光标所在链接的链接 */
function unlink() {
    editor!.chain().focus().extendMarkRange('link').unsetLink().run()
}

/** 用选中的候选替换光标前的查询文字，后面补一个空格 */
function mention({char, id, name}: Mention) {
    if (query?.char !== char) {
        return
    }
    editor!.chain().focus().insertContentAt(query.range, [
        {type: 'mention', attrs: {id: String(id), label: name, mentionSuggestionChar: char}},
        {type: 'text', text: ' '},
    ]).run()
}

/** / 菜单选中项：把「/关键词」换成给定文字（另一种候选的符号，或机器人命令） */
function replaceQuery(text: string) {
    if (query) {
        editor!.chain().focus().insertContentAt(query.range, text).run()
    }
}

boot(css, {
    init,
    theme: applyTheme,
    toggle,
    link,
    unlink,
    mention,
    replaceQuery,
    focus: () => editor?.commands.focus(),
})
