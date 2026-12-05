/**
 * 完整富文本编辑器（文件"文本"、工作汇报）的 schema：公共节点（@/editor/schema）之外，再加
 * - 引用、删除线、分隔线（旧版 TinyMCE 菜单栏里有）
 * - 表格：<table border="1" style="border-collapse: collapse; width: 100%;">（同旧版默认），可拖列宽
 * - 对齐：style="text-align: …"；缩进：style="padding-left: 40px;"（indent.ts）
 * - 视频（video.ts）、查找替换（find.ts）
 */
import type {Extensions} from '@tiptap/core'
import {TableKit} from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import {Placeholder} from '@tiptap/extensions'
import StarterKit from '@tiptap/starter-kit'
import {Checklist, ChecklistItem, ContentCodeBlock, ContentImage, LINK_OPTIONS, SpanUnderline, TextColor} from '../schema'
import {AiDiff} from './ai-diff'
import {Find} from './find'
import {Indent} from './indent'
import {Video} from './video'

export function richEditorExtensions(placeholder = ''): Extensions {
    return [
        StarterKit.configure({
            codeBlock: false,
            underline: false,
            link: LINK_OPTIONS,
        }),
        ContentCodeBlock,
        SpanUnderline,
        TextColor,
        Checklist,
        ChecklistItem.configure({nested: true}),
        ContentImage,
        TableKit.configure({
            table: {resizable: true, HTMLAttributes: {border: '1', style: 'border-collapse: collapse; width: 100%;'}},
        }),
        TextAlign.configure({types: ['heading', 'paragraph']}),
        Indent,
        Video,
        Find,
        AiDiff,
        Placeholder.configure({placeholder}),
    ]
}
