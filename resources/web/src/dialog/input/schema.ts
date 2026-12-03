/**
 * 聊天输入框的格式（网页输入框与 App 全屏编辑页共用，两边发出的 HTML 一致）
 * - 只保留加粗、删除线、斜体、下划线、引用、链接、有序 / 无序 / 清单列表、图片；提及另由 mention.ts 提供
 * - 粘贴时其余格式按 schema 自动丢弃；没有软换行（后端只认段落）
 * - 不依赖网页的 UI 与 store，全屏编辑页单独打包时也能用
 */
import type {Extensions} from '@tiptap/core'
import Image from '@tiptap/extension-image'
import {TaskItem, TaskList} from '@tiptap/extension-list'
import StarterKit from '@tiptap/starter-kit'

/** 保留表情图的 class 和 data-asset / data-name（后端据此识别动画表情） */
const ChatImage = Image.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            'class': {default: null},
            'data-asset': {default: null},
            'data-name': {default: null},
        }
    },
}).configure({inline: true, allowBase64: true})

export function chatSchema(): Extensions {
    return [
        StarterKit.configure({
            heading: false,
            codeBlock: false,
            code: false,
            horizontalRule: false,
            hardBreak: false,
            trailingNode: false,
            link: {openOnClick: false, autolink: false},
        }),
        TaskList,
        TaskItem.configure({nested: false}),
        ChatImage,
    ]
}
