<script setup lang="ts">
/**
 * Markdown 编辑器（md-editor-v3，文件 Markdown 用）；高度占满父元素
 * - 工具栏同旧版：撤销重做 | 标题 加粗 斜体 删除线 引用 | 列表 清单 表格 | 链接 图片 代码 公式 图表 || 预览 目录 全屏
 * - 图片按钮弹菜单：上传图片、浏览图片空间、上传本地文件（插入"名称 (大小)"链接）
 * - 粘贴 / 拖入文件：图片插入 ![名称](地址)，其余插入文件链接；上传中显示"正在上传文件..."
 * - 预览里点图片打开图片查看器（带上预览里所有图片）
 * - 窗口宽于 1200 时默认打开目录（占一栏，不盖住预览）；窄屏默认不分栏预览
 * - 页面全屏进浮层栈：层级跟其它浮层统一，返回手势（安卓返回键等）退出全屏
 * - Ctrl / ⌘ + S emit save
 */
import {computed, onMounted, ref, useTemplateRef, watch} from 'vue'
import {useEventListener, useWindowSize} from '@vueuse/core'
import {Copy, Image as ImageIcon} from 'lucide-vue-next'
import {type ExposeParam, MdEditor, NormalToolbar, type ToolbarNames} from 'md-editor-v3'
import {notifyEditorSelectionChange} from '@/ai/editor-bridge'
import {aiEditorFloatActions, aiEditorMenuItem, runAiEditorMenuCommand, triggerSelectionAiAction} from '@/ai/editor-menu'
import SelectionAiBar, {type SelectionAiAction, type SelectionAnchor} from '@/ai/SelectionAiBar.vue'
import {$L} from '@/i18n'
import {useLayer} from '@/ui/layer/stack'
import {openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import {useNarrow, useTouch} from '@/ui/viewport'
import ImageBrowser from '@/upload/ImageBrowser.vue'
import type {ImageValue} from '@/upload/image'
import {chooseFiles, clipboardFiles, preferHtmlPaste} from '@/utils/upload'
import {attachmentTitle} from '../attachment'
import {IMAGE_MAX_COUNT, useEditorUpload} from '../upload'
import {mdLanguage, mdTheme, previewClickedImage} from './setup'

const {placeholder = ''} = defineProps<{
    placeholder?: string
}>()

const content = defineModel<string>({default: ''})

const emit = defineEmits<{
    /** Ctrl / ⌘ + S */
    save: []
}>()

const TOOLBARS: ToolbarNames[] = [
    'revoke', 'next', '-',
    'title', 'bold', 'italic', 'strikeThrough', 'quote', '-',
    'unorderedList', 'orderedList', 'task', 'table', '-',
    'link', 0, 'code', 'codeRow', 'katex', 'mermaid',
    '=', 'preview', 'catalog', 'pageFullscreen',
]

const root = useTemplateRef<HTMLElement>('root')
const editor = useTemplateRef<ExposeParam>('editor')
const narrow = useNarrow()
const touch = useTouch()
const {width} = useWindowSize()
const browseOpen = ref(false)
const browsed = ref<ImageValue[]>([])
const pageFullscreen = ref(false)
const {zIndex} = useLayer(pageFullscreen, () => ({onBack: () => editor.value?.togglePageFullscreen(false)}))

/** 在光标处插入（替换选中的文字） */
function insert(text: string) {
    editor.value?.insert(() => ({targetValue: text}))
}

const upload = useEditorUpload<never>({
    image: (url, file) => insert(`![${file.name}](${url})\n`),
    file: data => insert(`[${attachmentTitle(data)}](${data.url})`),
})

watch(browseOpen, open => {
    if (!open && browsed.value.length > 0) {
        insert(browsed.value.map(item => `![image](${item.url})\n`).join(''))
        browsed.value = []
    }
})

function openImageMenu(event: MouseEvent) {
    openMenu({
        target: event.currentTarget as Element,
        items: [
            {label: $L('上传图片'), command: 'upload'},
            {label: $L('浏览图片空间'), command: 'browse'},
            {label: $L('上传本地文件'), command: 'file'},
        ],
        onSelect: ({command}) => {
            if (command === 'upload') {
                void chooseFiles({multiple: true, accept: 'image/*'}).then(files => upload.uploadImages(files))
            } else if (command === 'browse') {
                browseOpen.value = true
            } else {
                void chooseFiles({multiple: true}).then(files => upload.uploadFiles(files))
            }
        },
    })
}

/** 粘贴 / 拖入的文件在 md-editor 之前接住（它自己只收图片、其余文件丢掉） */
function onTransfer(event: ClipboardEvent | DragEvent) {
    const isPaste = 'clipboardData' in event
    const files = isPaste
        ? clipboardFiles(event.clipboardData)
        : [...event.dataTransfer?.files ?? []]
    if (isPaste && preferHtmlPaste(event.clipboardData, files)) {
        return
    }
    if (upload.insertFiles(files)) {
        event.preventDefault()
        event.stopPropagation()
    }
}

onMounted(() => {
    editor.value?.on('pageFullscreen', status => pageFullscreen.value = status)
    if (width.value > 1200) {
        editor.value?.toggleCatalog(true)
    }
})

let lastSelectionText = ''
const selectionAnchor = ref<SelectionAnchor | null>(null)
let pointerDown: {x: number, y: number} | null = null

const floatActions = computed(() => aiEditorFloatActions('markdown'))

function clearSelectionAnchor() {
    selectionAnchor.value = null
}

function updateSelectionAnchor(mouseEvent?: MouseEvent) {
    if (touch.value || floatActions.value.length === 0) {
        selectionAnchor.value = null
        return
    }
    const text = (editor.value?.getSelectedText?.() ?? '').trim()
    if (!text) {
        selectionAnchor.value = null
        return
    }
    const area = root.value?.querySelector('.md-editor-content') ?? root.value
    const boundsRect = area?.getBoundingClientRect()
    const bounds = boundsRect
        ? {left: boundsRect.left, top: boundsRect.top, right: boundsRect.right, bottom: boundsRect.bottom}
        : {left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight}

    let anchor: SelectionAnchor | null = null
    const domSel = window.getSelection()
    if (domSel && domSel.rangeCount > 0 && !domSel.isCollapsed) {
        const rangeRect = domSel.getRangeAt(0).getBoundingClientRect()
        if (rangeRect.width > 0 || rangeRect.height > 0) {
            anchor = {
                x: Math.round((rangeRect.left + rangeRect.right) / 2),
                topY: Math.round(rangeRect.top),
                bottomY: Math.round(rangeRect.bottom),
                bounds,
            }
        }
    }
    if (!anchor && mouseEvent) {
        const start = pointerDown ?? {x: mouseEvent.clientX, y: mouseEvent.clientY}
        anchor = {
            x: Math.round((start.x + mouseEvent.clientX) / 2),
            topY: Math.round(Math.min(start.y, mouseEvent.clientY)),
            bottomY: Math.round(Math.max(start.y, mouseEvent.clientY)),
            bounds,
        }
    }
    selectionAnchor.value = anchor
}

function onMouseDown(event: MouseEvent) {
    clearSelectionAnchor()
    pointerDown = event.button === 0 ? {x: event.clientX, y: event.clientY} : null
}

function onMouseUp(event: MouseEvent) {
    syncSelection()
    if (event.button === 0) {
        requestAnimationFrame(() => updateSelectionAnchor(event))
    }
    pointerDown = null
}

function onKeyUp(event: KeyboardEvent) {
    syncSelection()
    if (event.key === 'Escape') {
        clearSelectionAnchor()
        return
    }
    if (event.shiftKey || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a')) {
        requestAnimationFrame(() => updateSelectionAnchor())
    } else if (!(editor.value?.getSelectedText?.() ?? '').trim()) {
        clearSelectionAnchor()
    }
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
        clearSelectionAnchor()
    }
})

function onFloatAction(action: SelectionAiAction) {
    clearSelectionAnchor()
    triggerSelectionAiAction(action)
}

function syncSelection() {
    const text = (editor.value?.getSelectedText?.() ?? '').trim()
    if (text !== lastSelectionText) {
        lastSelectionText = text
        notifyEditorSelectionChange()
    }
}

function getSelection(): {text: string} | undefined {
    const live = (editor.value?.getSelectedText?.() ?? '').trim()
    const text = live || lastSelectionText
    return text ? {text} : undefined
}

function getVisibleText(): string | undefined {
    const el = root.value
    if (!el) {
        return undefined
    }
    const vh = window.innerHeight || 0
    const vw = window.innerWidth || 0
    const area = el.querySelector('.md-editor-preview') ?? el.querySelector('.cm-content')
    if (!area) {
        return content.value.trim() || undefined
    }
    const lines: string[] = []
    for (const child of Array.from(area.children)) {
        const rect = child.getBoundingClientRect()
        if (vh > 0 && vw > 0 && rect.width > 0 && rect.height > 0) {
            if (rect.bottom < 0 || rect.top > vh || rect.right < 0 || rect.left > vw) {
                continue
            }
        }
        const t = (child.textContent ?? '').trim()
        if (t) {
            lines.push(t)
        }
    }
    return lines.join('\n').trim() || undefined
}

function replaceSelection(text: string): boolean {
    if (!editor.value) {
        return false
    }
    editor.value.insert(() => ({targetValue: text}))
    lastSelectionText = ''
    notifyEditorSelectionChange()
    return true
}

function onContextMenu(event: MouseEvent) {
    clearSelectionAnchor()
    if (touch.value) {
        return
    }
    syncSelection()
    const selected = getSelection()?.text ?? ''
    const hasSelection = !!selected
    const aiItem = aiEditorMenuItem('markdown', {hasSelection})
    if (!aiItem) {
        return
    }
    event.preventDefault()
    openMenu({
        target: {x: event.clientX, y: event.clientY},
        items: [
            aiItem,
            {label: $L('复制'), icon: Copy, command: 'copy', disabled: !hasSelection, divided: true},
        ],
        onSelect: ({command}) => {
            if (command === 'copy' && selected) {
                void navigator.clipboard?.writeText(selected).then(() => toast.success($L('复制成功')))
                return
            }
            runAiEditorMenuCommand(String(command), 'markdown', {hasSelection})
        },
    })
}

defineExpose({
    focus: () => editor.value?.focus(),
    getSelection,
    getVisibleText,
    replaceSelection,
})
</script>

<template>
    <div
        ref="root"
        class="relative h-full min-h-0"
        @click="previewClickedImage($event, root)"
        @mousedown="onMouseDown"
        @mouseup="onMouseUp"
        @keyup="onKeyUp"
        @wheel.passive="clearSelectionAnchor"
        @contextmenu="onContextMenu"
        @paste.capture="onTransfer"
        @drop.capture="onTransfer"
    >
        <MdEditor
            ref="editor"
            v-model="content"
            class="h-full!"
            :style="{'--md-fullscreen-z': zIndex}"
            :theme="mdTheme"
            :language="mdLanguage"
            :placeholder
            :toolbars="TOOLBARS"
            :preview="!narrow"
            preview-theme="vuepress"
            catalog-layout="flat"
            no-prettier
            no-upload-img
            no-echarts
            no-img-zoom-in
            @save="emit('save')"
        >
            <template #defToolbars>
                <NormalToolbar :title="$L('图片')" @click="openImageMenu">
                    <DooIcon class="md-editor-icon" :icon="ImageIcon" />
                </NormalToolbar>
            </template>
        </MdEditor>
        <div
            v-if="upload.uploading.value > 0"
            :class="pageFullscreen ? 'fixed' : 'absolute'"
            :style="{zIndex: pageFullscreen ? zIndex + 1 : 10}"
            class="inset-0 flex flex-col items-center justify-center gap-2 bg-surface/60 text-text-2"
        >
            <DooSpin />{{ $L('正在上传文件...') }}
        </div>
        <ImageBrowser v-model:open="browseOpen" v-model="browsed" :max="IMAGE_MAX_COUNT" />
        <SelectionAiBar
            fixed
            :visible="selectionAnchor !== null"
            :anchor="selectionAnchor"
            :actions="floatActions"
            :z-index="pageFullscreen ? zIndex + 2 : 60"
            @select="onFloatAction"
        />
    </div>
</template>
