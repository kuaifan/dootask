/**
 * 富文本内容的公共 schema（任务描述、文件"文本"、工作汇报共用）：读写与旧版（TinyMCE）相同的 HTML，历史内容原样读进来、保存后其他端照常显示
 * - 清单：<ul class="tox-checklist"><li class="tox-checklist--checked">（后端生成任务摘要时按这个识别勾选）
 * - 下划线 / 颜色：<span style="…">（旧版没有 <u>）
 * - 代码块：<pre class="language-xxx"><code>
 * - 图片：行内，保留 original-width / original-height（后端保存 base64 图片时写入，预览按它定尺寸）
 */
import {Mark, mergeAttributes} from '@tiptap/core'
import CodeBlock from '@tiptap/extension-code-block'
import Image from '@tiptap/extension-image'
import {TaskItem, TaskList} from '@tiptap/extension-list'
import Underline from '@tiptap/extension-underline'

const LANGUAGE_PREFIX = 'language-'

function languageOf(element: Element | null | undefined): string | null {
    const name = [...element?.classList ?? []].find(item => item.startsWith(LANGUAGE_PREFIX))
    return name ? name.slice(LANGUAGE_PREFIX.length) : null
}

export const ContentCodeBlock = CodeBlock.extend({
    addAttributes() {
        return {
            language: {
                default: null,
                parseHTML: element => languageOf(element) ?? languageOf(element.firstElementChild),
                renderHTML: ({language}) => language ? {class: `${LANGUAGE_PREFIX}${language}`} : {},
            },
        }
    },
    renderHTML({HTMLAttributes}) {
        return ['pre', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), ['code', 0]]
    },
})

export const SpanUnderline = Underline.extend({
    renderHTML() {
        return ['span', {style: 'text-decoration: underline;'}, 0]
    },
})

declare module '@tiptap/core' {
    interface Commands<ReturnType> {
        textColor: {
            /** 文字颜色 / 背景色，空串为清除 */
            setTextColor: (kind: TextColorKind, color: string) => ReturnType
        }
    }
}

export type TextColorKind = 'color' | 'background-color'

/** 文字颜色、背景色：<span style="color: …; background-color: …"> */
export const TextColor = Mark.create({
    name: 'textColor',
    addAttributes() {
        return {
            color: {default: null},
            background: {default: null},
        }
    },
    parseHTML() {
        return [{
            tag: 'span[style]',
            consuming: false,
            getAttrs: element => {
                const {color, backgroundColor} = element.style
                return color || backgroundColor ? {color: color || null, background: backgroundColor || null} : false
            },
        }]
    },
    renderHTML({HTMLAttributes}) {
        const style = [
            HTMLAttributes['color'] && `color: ${HTMLAttributes['color']};`,
            HTMLAttributes['background'] && `background-color: ${HTMLAttributes['background']};`,
        ].filter(Boolean).join(' ')
        return ['span', {style}, 0]
    },
    addCommands() {
        return {
            setTextColor: (kind, color) => ({chain, editor}) => {
                const attrs = {...editor.getAttributes(this.name)}
                attrs[kind === 'color' ? 'color' : 'background'] = color || null
                return attrs['color'] || attrs['background']
                    ? chain().setMark(this.name, attrs).run()
                    : chain().unsetMark(this.name).run()
            },
        }
    },
})

/** 清单：读旧版 tox-checklist（也认 Tiptap 自己的 taskList，如从聊天里粘贴的） */
export const Checklist = TaskList.extend({
    parseHTML() {
        return [{tag: 'ul.tox-checklist', priority: 60}, ...this.parent?.() ?? []]
    },
    renderHTML() {
        return ['ul', {class: 'tox-checklist'}, 0]
    },
})

export const ChecklistItem = TaskItem.extend({
    addAttributes() {
        return {
            checked: {
                default: false,
                keepOnSplit: false,
                parseHTML: element => element.classList.contains('tox-checklist--checked') || ['', 'true'].includes(element.getAttribute('data-checked') ?? 'false'),
                renderHTML: ({checked}) => checked ? {class: 'tox-checklist--checked'} : {},
            },
        }
    },
    parseHTML() {
        return [{tag: 'li', priority: 60, context: 'taskList/'}, ...this.parent?.() ?? []]
    },
    renderHTML({HTMLAttributes}) {
        return ['li', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0]
    },
})

export const ContentImage = Image.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            'original-width': {default: null},
            'original-height': {default: null},
        }
    },
}).configure({inline: true, allowBase64: true})

/** 链接：新窗口打开，不自动加 rel / class（同旧版） */
export const LINK_OPTIONS = {openOnClick: false, autolink: true, HTMLAttributes: {target: '_blank', rel: null, class: null}} as const
