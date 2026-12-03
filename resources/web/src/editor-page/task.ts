/**
 * App 原生任务描述编辑页（见 bridge.md「任务」task.editorPage）：与网页任务描述同一套扩展（task/editor/extensions.ts），保存的 HTML 一致
 * - 只负责编辑，工具栏、链接输入、选图由原生提供；页面以服务器站点为 baseUrl 加载，描述里的相对地址照常显示
 *
 * 页面 → 原生：
 *   {type: 'boot'}            脚本就绪，等原生 init
 *   {type: 'ready'}           init 完成并已聚焦
 *   {type: 'error'}           编辑器加载失败
 *   {type: 'change', dirty}   内容变化；dirty 为与打开时不同
 *   {type: 'state', formats}  光标处的格式：{checklist, bullist, numlist, heading, bold, italic, underline, link}
 *   {type: 'content', html}   回应 getContent
 *   {type: 'blurred'}         回应 blur：已失焦（键盘随之收起），原生可以离开页面
 * 原生 → 页面（window.editor）：init、theme、command、link、unlink、insertImage、getContent、focus、blur
 */
import {Editor} from '@tiptap/core'
import contentCss from '@/editor/content.css?inline'
import {sameContent} from '@/editor/content'
import {taskEditorExtensions} from '@/task/editor/extensions'
import {applyTheme, boot, post} from './bridge'
import css from './task.css?inline'

interface InitOptions {
    /** 描述原文 */
    html?: string
    placeholder?: string
    colors?: Record<string, string>
    /** 深色模式（勾选框等跟着用深色） */
    dark?: boolean
}

let editor: Editor | null = null
let initial = ''
let lastState = ''
let lastDirty = false

function reportState() {
    const formats = {
        checklist: editor!.isActive('taskList'),
        bullist: editor!.isActive('bulletList'),
        numlist: editor!.isActive('orderedList'),
        heading: editor!.isActive('heading'),
        bold: editor!.isActive('bold'),
        italic: editor!.isActive('italic'),
        underline: editor!.isActive('underline'),
        link: editor!.isActive('link'),
    }
    const key = JSON.stringify(formats)
    if (key !== lastState) {
        lastState = key
        post({type: 'state', formats})
    }
}

function reportChange() {
    const dirty = !sameContent(editor!.getHTML(), initial)
    if (dirty !== lastDirty) {
        lastDirty = dirty
        post({type: 'change', dirty})
    }
}

function init({html, placeholder, colors, dark}: InitOptions) {
    applyTheme(colors)
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    try {
        editor = new Editor({
            element: document.getElementById('editor')!,
            content: html ?? '',
            extensions: taskEditorExtensions({placeholder: () => placeholder ?? ''}),
            editorProps: {attributes: {class: 'rich-content'}},
        })
    } catch {
        post({type: 'error'})
        return
    }
    initial = editor.getHTML()
    editor.on('update', reportChange)
    editor.on('transaction', reportState)
    window.addEventListener('resize', () => editor?.commands.scrollIntoView())
    editor.commands.focus('end')
    reportState()
    post({type: 'ready'})
}

/** 格式：列表与标题作用于所在行，其余作用于选中文字（没有选中时作用于接着输入的文字） */
function command(name: string) {
    const chain = editor!.chain().focus()
    switch (name) {
        case 'checklist':
            chain.toggleTaskList()
            break
        case 'bullist':
            chain.toggleBulletList()
            break
        case 'numlist':
            chain.toggleOrderedList()
            break
        case 'heading':
            if (editor!.isActive('heading')) {
                chain.setParagraph()
            } else {
                chain.setHeading({level: 2})
            }
            break
        case 'bold':
            chain.toggleBold()
            break
        case 'italic':
            chain.toggleItalic()
            break
        case 'underline':
            chain.toggleUnderline()
            break
    }
    chain.run()
}

/** 选中文字设为链接；没有选中时插入以网址为文字的链接 */
function link(url: string) {
    const chain = editor!.chain().focus()
    if (editor!.state.selection.empty) {
        chain.insertContent([{type: 'text', text: url, marks: [{type: 'link', attrs: {href: url}}]}, {type: 'text', text: ' '}])
    } else {
        chain.setLink({href: url})
    }
    chain.run()
}

/** 插入图片（data URL，保存时服务器转存为文件并记下原图尺寸） */
function insertImage(src: string) {
    editor!.chain().focus().insertContent({type: 'image', attrs: {src}}).run()
}

boot(css + contentCss, {
    init,
    theme: applyTheme,
    command,
    link,
    unlink: () => editor!.chain().focus().extendMarkRange('link').unsetLink().run(),
    insertImage,
    getContent: () => post({type: 'content', html: editor ? editor.getHTML() : initial}),
    focus: () => editor?.commands.focus(),
    blur: () => {
        editor?.commands.blur()
        ;(document.activeElement as HTMLElement | null)?.blur()
        post({type: 'blurred'})
    },
})
