/**
 * 任务描述编辑器的 schema（公共节点见 @/editor/schema）
 * - 允许的格式：标题 1–6、加粗、斜体、下划线、文字颜色 / 背景色、链接、有序 / 无序列表、清单、引用、代码块、行内代码、表格、图片、换行
 *   保留引用与表格，避免打开历史或 Markdown 导入的描述不改直接保存时被降级/压平；删除线与分隔线仍不进 schema
 */
import type {Extensions} from '@tiptap/core'
import {TableKit} from '@tiptap/extension-table'
import {Placeholder} from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import {Checklist, ChecklistItem, ContentCodeBlock, ContentImage, LINK_OPTIONS, SpanUnderline, TextColor} from '@/editor/schema'
import {AiDiff} from '@/editor/rich/ai-diff'

export interface TaskEditorExtensionOptions {
    placeholder: () => string
    /** 只读时点清单的勾选框：返回 false 撤回 */
    onReadOnlyChecked?: () => boolean
}

export function taskEditorExtensions(options: TaskEditorExtensionOptions): Extensions {
    return [
        StarterKit.configure({
            strike: false,
            horizontalRule: false,
            codeBlock: false,
            underline: false,
            trailingNode: false,
            link: LINK_OPTIONS,
        }),
        ContentCodeBlock,
        SpanUnderline,
        TextColor,
        Checklist,
        ChecklistItem.configure({nested: true, onReadOnlyChecked: options.onReadOnlyChecked}),
        ContentImage,
        TableKit.configure({
            table: {HTMLAttributes: {border: '1', style: 'border-collapse: collapse; width: 100%;'}},
        }),
        AiDiff,
        // 触屏上编辑框点开全屏前是只读的，也要显示占位；真正只读时由调用方返回空字符串
        Placeholder.configure({placeholder: () => options.placeholder(), showOnlyWhenEditable: false}),
    ]
}
