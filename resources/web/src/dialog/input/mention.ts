/**
 * 提及节点（@成员、#任务、~文件、%汇报）
 * - 输出旧版 Quill 的结构，后端按它把提及转成 `[:@:id:name:]`：
 *   `<span class="mention" data-denotation-char="@" data-id="1" data-value="名字"><span contenteditable="false"><span class="ql-mention-denotation-char">@</span>名字</span></span>`
 * - 解析时同时认渲染后的消息格式（编辑消息、粘贴消息内容）：
 *   `span.mention.user` / `span.mention.task`（data-id），`a.mention.file` / `a.mention.report`（href 作为 id，后端认分享地址）
 */
import Mention from '@tiptap/extension-mention'

export const MENTION_CHARS = ['@', '#', '~', '%'] as const
export type MentionChar = typeof MENTION_CHARS[number]

const CLASS_CHAR: Record<string, MentionChar> = {user: '@', task: '#', file: '~', report: '%'}

export interface MentionAttrs {
    id: string
    label: string
    mentionSuggestionChar: MentionChar
}

/** 从元素读出提及属性，不是提及返回 false */
export function readMention(element: HTMLElement): MentionAttrs | false {
    const quillChar = element.getAttribute('data-denotation-char')
    if (quillChar) {
        const id = element.getAttribute('data-id')
        return id && (MENTION_CHARS as readonly string[]).includes(quillChar)
            ? {id, label: element.getAttribute('data-value') ?? '', mentionSuggestionChar: quillChar as MentionChar}
            : false
    }
    const type = Object.keys(CLASS_CHAR).find(name => element.classList.contains(name))
    if (!type) {
        return false
    }
    const char = CLASS_CHAR[type]
    const id = element.tagName === 'A' ? element.getAttribute('href') : element.getAttribute('data-id')
    if (!id) {
        return false
    }
    const text = element.textContent ?? ''
    return {id, label: text.startsWith(char) ? text.slice(char.length) : text, mentionSuggestionChar: char}
}

export const ChatMention = Mention.extend({
    // 高于输入框快捷键（editor.ts 的 chatKeys），列表开着时回车、上下键先给列表
    priority: 110,
    addAttributes() {
        return {
            id: {default: null, rendered: false},
            label: {default: null, rendered: false},
            mentionSuggestionChar: {default: '@', rendered: false},
        }
    },

    parseHTML() {
        return [
            // 优先于链接标记，否则 a.mention 会被当成普通链接
            {tag: 'span.mention', priority: 100, getAttrs: element => readMention(element)},
            {tag: 'a.mention', priority: 100, getAttrs: element => readMention(element)},
        ]
    },

    renderHTML({node}) {
        const {id, label, mentionSuggestionChar: char} = node.attrs as MentionAttrs
        return [
            'span',
            {'class': 'mention', 'data-denotation-char': char, 'data-id': id, 'data-value': label},
            ['span', {contenteditable: 'false'}, ['span', {class: 'ql-mention-denotation-char'}, char], label],
        ]
    },

    renderText({node}) {
        return `${node.attrs.mentionSuggestionChar}${node.attrs.label}`
    },
})
