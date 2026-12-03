<script setup lang="ts">
/**
 * 格式按钮：加粗、删除线、斜体、下划线、引用、链接、有序 / 无序 / 清单列表（选中文字的浮动工具栏、全屏输入底部共用）
 * - 当前已有的格式高亮；链接按钮弹出输入框填地址，已有链接时再点取消链接
 * - 按下时不抢焦点，选区保持
 */
import type {Component} from 'vue'
import type {Editor} from '@tiptap/core'
import {Bold, Italic, Link, List, ListChecks, ListOrdered, Strikethrough, Underline} from 'lucide-vue-next'
import {dialog} from '@/ui/dialog'
import {$L} from '@/i18n'
import {DooBlockquote} from '../icons'

const {editor, version} = defineProps<{
    editor: Editor
    /** 编辑器状态版本（选区或内容变了就加一），用来刷新高亮 */
    version: number
}>()

interface Tool {
    name: string
    icon: Component
    /** 自绘图标（实心）比 lucide 线条图标小一圈 */
    solid?: boolean
    run: () => void
}

const TOOLS: Tool[] = [
    {name: 'bold', icon: Bold, run: () => editor.chain().focus().toggleBold().run()},
    {name: 'strike', icon: Strikethrough, run: () => editor.chain().focus().toggleStrike().run()},
    {name: 'italic', icon: Italic, run: () => editor.chain().focus().toggleItalic().run()},
    {name: 'underline', icon: Underline, run: () => editor.chain().focus().toggleUnderline().run()},
    {name: 'blockquote', icon: DooBlockquote, solid: true, run: () => editor.chain().focus().toggleBlockquote().run()},
    {name: 'link', icon: Link, run: toggleLink},
    {name: 'orderedList', icon: ListOrdered, run: () => editor.chain().focus().toggleOrderedList().run()},
    {name: 'bulletList', icon: List, run: () => editor.chain().focus().toggleBulletList().run()},
    {name: 'taskList', icon: ListChecks, run: () => editor.chain().focus().toggleTaskList().run()},
]

function active(name: string): boolean {
    void version
    return editor.isActive(name)
}

async function toggleLink() {
    if (editor.isActive('link')) {
        editor.chain().focus().extendMarkRange('link').unsetLink().run()
        return
    }
    const {from, to} = editor.state.selection
    const href = await dialog.input({
        title: $L('链接地址'),
        placeholder: 'https://',
        autofocus: true,
        onOk: value => value.trim() ? undefined : $L('请输入完整的链接地址'),
    })
    if (href) {
        editor.chain().focus().setTextSelection({from, to}).setLink({href: href.trim()}).run()
    }
}
</script>

<template>
    <ul class="flex items-center" @mousedown.prevent>
        <li v-for="tool in TOOLS" :key="tool.name">
            <button
                type="button"
                class="flex size-8 cursor-pointer items-center justify-center rounded hover:bg-fill"
                :class="active(tool.name) ? 'text-primary' : 'text-text-2'"
                @click="tool.run"
            >
                <component :is="tool.icon" :class="tool.solid ? 'size-3.5' : 'size-4.5'" />
            </button>
        </li>
    </ul>
</template>
