<script setup lang="ts">
/**
 * 富文本工具栏（RichEditor 行内与全屏共用）
 * - 桌面：撤销 / 重做 | 段落样式 | 图片、文件 | 加粗 / 斜体 / 下划线、文字颜色 / 背景色 | 左中右对齐 | 有序 / 无序列表 | 减少 / 增加缩进
 *   | 链接、表情、视频、代码块、表格 | 查找替换、预览、全屏
 * - 触屏（compact）：图片 | 加粗 / 斜体 / 下划线、文字颜色 / 背景色 | 全屏
 * - 按下不抢编辑器焦点（mousedown.prevent），激活状态跟着 version 刷新
 */
import {computed, ref, type Component} from 'vue'
import type {Editor} from '@tiptap/core'
import {
    AlignCenter, AlignLeft, AlignRight, Bold, ChevronDown, Code, Eye, Image as ImageIcon, IndentDecrease, IndentIncrease, Italic, Link, List,
    ListOrdered, Maximize2, PaintBucket, Palette, Paperclip, Redo2, Search, Smile, Table, Underline, Undo2, Video,
} from 'lucide-vue-next'
import EmojiPanel from '@/dialog/input/EmojiPanel.vue'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import type {DropdownOption} from '@/ui/dropdown'
import type {EditorCommand, useEditorTools} from '../tools'
import {parseVideoInput} from './video'

export type ToolbarAction = 'find' | 'preview' | 'fullscreen'

const {editor, tools, version, compact = false, fullscreen = false} = defineProps<{
    editor: Editor
    tools: ReturnType<typeof useEditorTools>
    /** 编辑器每次变动加一，用来刷新激活状态 */
    version: number
    /** 触屏精简版 */
    compact?: boolean
    /** 在全屏里（不再显示全屏按钮） */
    fullscreen?: boolean
}>()

const emit = defineEmits<{
    action: [action: ToolbarAction]
}>()

/** 代码块语言（同旧版 TinyMCE codesample 的选项与 class） */
const CODE_LANGUAGES: ReadonlyArray<[string, string]> = [
    ['HTML/VUE/XML', 'markup'],
    ['JavaScript', 'javascript'],
    ['CSS', 'css'],
    ['PHP', 'php'],
    ['Ruby', 'ruby'],
    ['Python', 'python'],
    ['Java', 'java'],
    ['C', 'c'],
    ['C#', 'csharp'],
    ['C++', 'cpp'],
]

interface Tool {
    name: string
    label: string
    icon: Component
    run?: () => void
    active?: () => boolean
    disabled?: () => boolean
    /** 下拉菜单（每次打开时取，状态跟着光标） */
    items?: () => DropdownOption[]
    onCommand?: (command: string) => void
    /** 表情气泡 */
    emoji?: boolean
}

const emojiOpen = ref(false)

function chain() {
    return editor.chain().focus()
}

/* ---------- 段落样式 ---------- */

const blockItems = computed<DropdownOption[]>(() => {
    void version
    return [
        {label: $L('正文'), command: 'paragraph', checked: editor.isActive('paragraph') && !editor.isActive('blockquote')},
        ...[1, 2, 3, 4, 5, 6].map(level => ({label: $L('标题(*)', level), command: `heading:${level}`, checked: editor.isActive('heading', {level})})),
        {label: $L('引用'), command: 'blockquote', checked: editor.isActive('blockquote'), divided: true},
    ]
})

const blockLabel = computed(() => blockItems.value.find(item => item.checked)?.label ?? $L('正文'))

function setBlock(command: string) {
    if (command === 'blockquote') {
        chain().toggleBlockquote().run()
    } else if (command === 'paragraph') {
        chain().setParagraph().run()
    } else {
        chain().setHeading({level: Number(command.split(':')[1]) as 1 | 2 | 3 | 4 | 5 | 6}).run()
    }
}

/* ---------- 代码块 ---------- */

function codeItems(): DropdownOption[] {
    const current = editor.isActive('codeBlock') ? editor.getAttributes('codeBlock')['language'] as string | null : undefined
    return CODE_LANGUAGES.map(([label, language]) => ({label, command: language, checked: current === language}))
}

function setCode(language: string) {
    if (editor.isActive('codeBlock', {language})) {
        chain().toggleCodeBlock().run()
    } else if (editor.isActive('codeBlock')) {
        chain().updateAttributes('codeBlock', {language}).run()
    } else {
        chain().setCodeBlock({language}).run()
    }
}

/* ---------- 表格 ---------- */

function tableItems(): DropdownOption[] {
    if (!editor.isActive('table')) {
        return [{label: $L('插入表格'), command: 'insert'}]
    }
    const can = editor.can()
    return [
        {label: $L('上方插入行'), command: 'addRowBefore'},
        {label: $L('下方插入行'), command: 'addRowAfter'},
        {label: $L('删除行'), command: 'deleteRow'},
        {label: $L('左侧插入列'), command: 'addColumnBefore', divided: true},
        {label: $L('右侧插入列'), command: 'addColumnAfter'},
        {label: $L('删除列'), command: 'deleteColumn'},
        {label: $L('合并单元格'), command: 'mergeCells', divided: true, disabled: !can.mergeCells()},
        {label: $L('拆分单元格'), command: 'splitCell', disabled: !can.splitCell()},
        {label: $L('标题行'), command: 'toggleHeaderRow', checked: editor.isActive('tableHeader')},
        {label: $L('删除表格'), command: 'deleteTable', divided: true, danger: true},
    ]
}

type TableCommand = 'addRowBefore' | 'addRowAfter' | 'deleteRow' | 'addColumnBefore' | 'addColumnAfter' | 'deleteColumn'
    | 'mergeCells' | 'splitCell' | 'toggleHeaderRow' | 'deleteTable'

function runTable(command: string) {
    if (command === 'insert') {
        chain().insertTable({rows: 3, cols: 3, withHeaderRow: false}).run()
    } else {
        chain()[command as TableCommand]().run()
    }
}

/* ---------- 视频、表情 ---------- */

async function insertVideo() {
    const input = await dialog.input({
        title: $L('插入视频'),
        placeholder: $L('视频地址或嵌入代码'),
        multiline: true,
        autofocus: true,
        onOk: value => parseVideoInput(value) ? undefined : $L('请输入视频地址或嵌入代码'),
    })
    const attrs = input ? parseVideoInput(input) : null
    if (attrs) {
        chain().insertVideo(attrs).run()
    }
}

function insertEmoji(text: string) {
    chain().insertContent(text).run()
    emojiOpen.value = false
}

/* ---------- 工具清单 ---------- */

const image: Tool = {name: 'image', label: $L('图片'), icon: ImageIcon, items: () => tools.imageItems(), onCommand: command => tools.run(command as EditorCommand)}
const marks: Tool[] = [
    {name: 'bold', label: $L('加粗'), icon: Bold, run: () => tools.run('bold'), active: () => editor.isActive('bold')},
    {name: 'italic', label: $L('斜体'), icon: Italic, run: () => tools.run('italic'), active: () => editor.isActive('italic')},
    {name: 'underline', label: $L('下划线'), icon: Underline, run: () => tools.run('underline'), active: () => editor.isActive('underline')},
    {name: 'color', label: $L('文字颜色'), icon: Palette, items: () => tools.colorItems('color'), onCommand: command => tools.run(command as EditorCommand)},
    {name: 'background', label: $L('背景颜色'), icon: PaintBucket, items: () => tools.colorItems('background'), onCommand: command => tools.run(command as EditorCommand)},
]
const full: Tool = {name: 'fullscreen', label: $L('全屏'), icon: Maximize2, run: () => emit('action', 'fullscreen')}

function align(value: 'left' | 'center' | 'right', label: string, icon: Component): Tool {
    return {
        name: `align-${value}`,
        label,
        icon,
        // 再点一次取消（回到默认左对齐）
        run: () => editor.isActive({textAlign: value}) ? chain().unsetTextAlign().run() : chain().setTextAlign(value).run(),
        active: () => editor.isActive({textAlign: value}),
    }
}

/** 一组一行，组间竖线；null 位置放段落样式下拉 */
const groups = computed<Array<Tool[] | null>>(() => {
    if (compact) {
        return [[image], marks, ...fullscreen ? [] : [[full]]]
    }
    return [
        [
            {name: 'undo', label: $L('撤销'), icon: Undo2, run: () => chain().undo().run(), disabled: () => !editor.can().undo()},
            {name: 'redo', label: $L('重做'), icon: Redo2, run: () => chain().redo().run(), disabled: () => !editor.can().redo()},
        ],
        null,
        [image, {name: 'file', label: $L('上传文件'), icon: Paperclip, run: () => tools.run('file')}],
        marks,
        [align('left', $L('左对齐'), AlignLeft), align('center', $L('居中对齐'), AlignCenter), align('right', $L('右对齐'), AlignRight)],
        [
            {name: 'ordered', label: $L('有序列表'), icon: ListOrdered, run: () => chain().toggleOrderedList().run(), active: () => editor.isActive('orderedList')},
            {name: 'bullet', label: $L('无序列表'), icon: List, run: () => chain().toggleBulletList().run(), active: () => editor.isActive('bulletList')},
            {name: 'outdent', label: $L('减少缩进'), icon: IndentDecrease, run: () => chain().outdent().run()},
            {name: 'indent', label: $L('增加缩进'), icon: IndentIncrease, run: () => chain().indent().run()},
        ],
        [
            {name: 'link', label: $L('链接'), icon: Link, run: () => tools.run('link'), active: () => editor.isActive('link')},
            {name: 'emoji', label: $L('表情'), icon: Smile, emoji: true},
            {name: 'video', label: $L('视频'), icon: Video, run: () => void insertVideo()},
            {name: 'code', label: $L('代码块'), icon: Code, items: codeItems, onCommand: setCode},
            {name: 'table', label: $L('表格'), icon: Table, items: tableItems, onCommand: runTable},
        ],
        [
            {name: 'find', label: $L('查找替换'), icon: Search, run: () => emit('action', 'find')},
            {name: 'preview', label: $L('预览'), icon: Eye, run: () => emit('action', 'preview')},
            ...fullscreen ? [] : [full],
        ],
    ]
})

function isActive(tool: Tool): boolean {
    void version
    return tool.active?.() ?? false
}

function isDisabled(tool: Tool): boolean {
    void version
    return tool.disabled?.() ?? false
}
</script>

<template>
    <div class="flex min-w-0 items-center overflow-x-auto px-2 py-1.5 [scrollbar-width:none]" @mousedown.prevent>
        <template v-for="(group, index) in groups" :key="index">
            <span v-if="index > 0" class="mx-1 h-4 w-px shrink-0 bg-separator" />
            <DooDropdown v-if="group === null" :items="blockItems" @command="command => setBlock(String(command))">
                <button type="button" class="flex h-8 shrink-0 items-center gap-0.5 rounded px-2 text-[13px] whitespace-nowrap text-text-2 hover:bg-fill-hover">
                    {{ blockLabel }}<DooIcon :icon="ChevronDown" class="text-[12px] text-text-3" />
                </button>
            </DooDropdown>
            <template v-for="tool in group" v-else :key="tool.name">
                <DooDropdown v-if="tool.items" :items="tool.items()" @command="command => tool.onCommand?.(String(command))">
                    <button
                        v-tooltip="tool.label"
                        type="button"
                        class="flex h-8 shrink-0 items-center gap-0.5 rounded px-1.5 hover:bg-fill-hover"
                        :class="tool.name === 'code' && editor.isActive('codeBlock') || tool.name === 'table' && editor.isActive('table') ? 'text-primary-text' : 'text-text-2'"
                    >
                        <DooIcon :icon="tool.icon" class="text-[16px]" /><DooIcon :icon="ChevronDown" class="text-[12px] text-text-3" />
                    </button>
                </DooDropdown>
                <DooPopover v-else-if="tool.emoji" v-model:open="emojiOpen" placement="bottom-start">
                    <button v-tooltip="{content: tool.label, disabled: emojiOpen}" type="button" class="flex size-8 shrink-0 items-center justify-center rounded text-[16px] text-text-2 hover:bg-fill-hover">
                        <DooIcon :icon="tool.icon" />
                    </button>
                    <template #content>
                        <div class="overflow-hidden rounded-[12px]">
                            <EmojiPanel emoji-only @emoji="insertEmoji" />
                        </div>
                    </template>
                </DooPopover>
                <button
                    v-else
                    v-tooltip="tool.label"
                    type="button"
                    class="flex size-8 shrink-0 items-center justify-center rounded text-[16px] disabled:cursor-not-allowed disabled:opacity-40"
                    :class="isActive(tool) ? 'bg-primary-soft text-primary-text' : 'text-text-2 hover:bg-fill-hover'"
                    :disabled="isDisabled(tool)"
                    @click="tool.run?.()"
                >
                    <DooIcon :icon="tool.icon" />
                </button>
            </template>
        </template>
    </div>
</template>
