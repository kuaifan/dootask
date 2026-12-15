<script setup lang="ts">
/**
 * 富文本编辑器（Tiptap，文件"文本"、工作汇报用；输出与旧版 TinyMCE 相同的 HTML，见 extensions.ts）；高度占满父元素，内容区自己滚动
 * - 顶部工具栏（RichToolbar，桌面完整、触屏精简）；查找替换条在工具栏下方，Ctrl / ⌘ + F 也能打开
 * - 全屏：同一个编辑器挪进全屏弹窗，右上角「完成」（或 Esc / 返回）收起
 * - 预览：弹窗里按只读样式显示当前内容，点图片看大图
 * - 粘贴 / 拖入文件：图片按图片上传（2048×2048 等比缩小），其余按文件上传插入链接；上传中显示"正在上传文件..."
 * - 只读：没有工具栏，点图片打开图片查看器（带上内容里所有图片），点链接打开
 * - 右键菜单（桌面编辑时）：清单、格式、颜色、链接、图片、预览图片、全屏
 * - Ctrl / ⌘ + S emit save；外部改了 v-model 且与编辑器内容不同时替换编辑器内容
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from 'vue'
import {useEventListener} from '@vueuse/core'
import {Editor} from '@tiptap/core'
import {Check, Maximize2} from 'lucide-vue-next'
import {notifyEditorSelectionChange} from '@/ai/editor-bridge'
import {aiEditorFloatActions, aiEditorMenuItem, runAiEditorMenuCommand, triggerSelectionAiAction} from '@/ai/editor-menu'
import SelectionAiBar, {type SelectionAiAction, type SelectionAnchor} from '@/ai/SelectionAiBar.vue'
import {openExternal} from '@/app/open'
import {$L} from '@/i18n'
import type {DropdownOption} from '@/ui/dropdown'
import {openMenu} from '@/ui/menu'
import {useTouch} from '@/ui/viewport'
import ImageBrowser from '@/upload/ImageBrowser.vue'
import {clipboardFiles, preferHtmlPaste} from '@/utils/upload'
import {sameContent} from '../content'
import {type EditorCommand, useEditorTools} from '../tools'
import {IMAGE_MAX_COUNT} from '../upload'
import AiDiffBar from './AiDiffBar.vue'
import type {AiDiffProposal} from './ai-diff'
import {richEditorExtensions} from './extensions'
import FindBar from './FindBar.vue'
import RichToolbar, {type ToolbarAction} from './RichToolbar.vue'
import '../content.css'

const {readonly = false, placeholder = ''} = defineProps<{
    readonly?: boolean
    placeholder?: string
}>()

const content = defineModel<string>({default: ''})

const emit = defineEmits<{
    /** Ctrl / ⌘ + S */
    save: []
}>()

const touch = useTouch()
const host = useTemplateRef<HTMLElement>('host')
const fullHost = useTemplateRef<HTMLElement>('fullHost')
const fullscreen = ref(false)
const finding = ref(false)
const previewOpen = ref(false)
const previewHtml = ref('')
/** 让工具栏的激活状态、查找结果跟着编辑器刷新 */
const version = ref(0)
const selectionAnchor = ref<SelectionAnchor | null>(null)
let pointerDragging = false

const floatActions = computed(() => aiEditorFloatActions('rich', {readonly}))

function clearSelectionAnchor() {
    selectionAnchor.value = null
}

function updateSelectionAnchor() {
    if (touch.value || pointerDragging || floatActions.value.length === 0) {
        selectionAnchor.value = null
        return
    }
    const {from, to} = editor.state.selection
    if (from === to || !getSelection()) {
        selectionAnchor.value = null
        return
    }
    const scrollEl = (fullscreen.value ? fullHost.value : host.value)?.parentElement
    const boundsRect = scrollEl?.getBoundingClientRect()
    const bounds = boundsRect
        ? {left: boundsRect.left, top: boundsRect.top, right: boundsRect.right, bottom: boundsRect.bottom}
        : {left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight}

    let rect: {left: number, top: number, right: number, bottom: number} | null = null
    const domSel = window.getSelection()
    if (domSel && domSel.rangeCount > 0 && !domSel.isCollapsed) {
        const rangeRect = domSel.getRangeAt(0).getBoundingClientRect()
        if (rangeRect.width > 0 || rangeRect.height > 0) {
            rect = rangeRect
        }
    }
    if (!rect) {
        try {
            const start = editor.view.coordsAtPos(from)
            const end = editor.view.coordsAtPos(to)
            rect = {
                left: Math.min(start.left, end.left),
                top: Math.min(start.top, end.top),
                right: Math.max(start.right, end.right),
                bottom: Math.max(start.bottom, end.bottom),
            }
        } catch {
            selectionAnchor.value = null
            return
        }
    }
    if (rect.bottom < bounds.top || rect.top > bounds.bottom) {
        selectionAnchor.value = null
        return
    }
    selectionAnchor.value = {
        x: Math.round((rect.left + rect.right) / 2),
        topY: Math.round(rect.top),
        bottomY: Math.round(rect.bottom),
        bounds,
    }
}

function onEditorMouseDown(event: MouseEvent) {
    if (event.button === 0) {
        pointerDragging = true
    }
    clearSelectionAnchor()
}

useEventListener(window, 'mouseup', () => {
    if (!pointerDragging) {
        return
    }
    pointerDragging = false
    requestAnimationFrame(updateSelectionAnchor)
})

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
        clearSelectionAnchor()
    }
})

function onFloatAction(action: SelectionAiAction) {
    clearSelectionAnchor()
    triggerSelectionAiAction(action)
}

const editor: Editor = new Editor({
    content: content.value,
    editable: !readonly,
    extensions: richEditorExtensions(placeholder),
    editorProps: {
        attributes: {class: 'rich-content'},
        handlePaste(_view, event) {
            const files = clipboardFiles(event.clipboardData)
            if (preferHtmlPaste(event.clipboardData, files)) {
                return false
            }
            return tools.insertFiles(files)
        },
        handleDrop(view, event) {
            const pos = view.posAtCoords({left: event.clientX, top: event.clientY})?.pos
            return tools.insertFiles(event.dataTransfer?.files, pos)
        },
        handleClick(view, _pos, event) {
            const target = event.target as Element
            const link = target.closest?.('a[href]')?.getAttribute('href')
            if (link && (!view.editable || event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                openExternal(link)
                return true
            }
            if (!view.editable && target.tagName === 'IMG') {
                tools.preview(target.getAttribute('src') ?? undefined)
                return true
            }
            return false
        },
        handleKeyDown(_view, event) {
            if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) {
                return false
            }
            const key = event.key.toLowerCase()
            if (key === 's') {
                event.preventDefault()
                emit('save')
                return true
            }
            if (key === 'f' && editor.isEditable) {
                event.preventDefault()
                finding.value = true
                return true
            }
            return false
        },
    },
    onUpdate: () => {
        content.value = editor.getHTML()
    },
    onSelectionUpdate: () => {
        notifyEditorSelectionChange()
        if (!pointerDragging) {
            requestAnimationFrame(updateSelectionAnchor)
        }
    },
    onBlur: () => {
        clearSelectionAnchor()
    },
    onTransaction: () => version.value++,
})

const tools = useEditorTools(() => editor)

watch(content, value => {
    if (!sameContent(value, editor.getHTML())) {
        editor.commands.setContent(value || '', {emitUpdate: false})
    }
})

watch(() => readonly, value => {
    editor.setEditable(!value, false)
    if (value) {
        fullscreen.value = false
        finding.value = false
    }
})

onMounted(() => host.value?.appendChild(editor.view.dom))
onBeforeUnmount(() => {
    editor.destroy()
    notifyEditorSelectionChange()
})

/* ---------- 全屏、预览 ---------- */

watch(fullscreen, value => void nextTick(() => {
    const target = value ? fullHost.value : host.value
    target?.appendChild(editor.view.dom)
    if (value) {
        editor.commands.focus()
    }
}))

function onAction(action: ToolbarAction) {
    switch (action) {
        case 'find':
            finding.value = !finding.value
            break
        case 'preview':
            previewHtml.value = editor.getHTML()
            previewOpen.value = true
            break
        case 'fullscreen':
            fullscreen.value = true
            break
    }
}

function onPreviewClick(event: MouseEvent) {
    const target = event.target as Element
    if (target.tagName === 'IMG') {
        tools.preview(target.getAttribute('src') ?? undefined)
    }
}

/* ---------- 右键菜单 ---------- */

function onContextMenu(event: MouseEvent) {
    clearSelectionAnchor()
    if (touch.value || readonly) {
        return
    }
    event.preventDefault()
    // 右键图片时选中它（菜单里的「预览图片」据此判断）
    const pos = editor.view.posAtCoords({left: event.clientX, top: event.clientY})
    if ((event.target as Element).tagName === 'IMG' && pos) {
        editor.commands.setNodeSelection(pos.inside > -1 ? pos.inside : pos.pos)
    }
    const hasSelection = !!getSelection()
    const aiItem = aiEditorMenuItem('rich', {readonly, hasSelection})
    const extra: DropdownOption[] = fullscreen.value ? [] : [{label: $L('全屏'), icon: Maximize2, command: 'full', divided: true}]
    const baseItems = tools.menuItems(extra)
    const items: DropdownOption[] = aiItem
        ? [aiItem, ...baseItems.map((item, index) => index === 0 ? {...item, divided: true} : item)]
        : baseItems
    openMenu({
        target: {x: event.clientX, y: event.clientY},
        items,
        onSelect: ({command}) => {
            if (runAiEditorMenuCommand(String(command), 'rich', {readonly, hasSelection})) {
                return
            }
            if (command === 'full') {
                fullscreen.value = true
            } else {
                tools.run(command as EditorCommand)
            }
        },
    })
}

const uploading = computed(() => tools.uploading.value > 0)

function getSelection(): {text: string} | undefined {
    const {from, to} = editor.state.selection
    if (from === to) {
        return undefined
    }
    const text = editor.state.doc.textBetween(from, to, '\n').trim()
    return text ? {text} : undefined
}

function getVisibleText(): string | undefined {
    const dom = editor.view?.dom
    if (!dom) {
        return undefined
    }
    const vh = window.innerHeight || 0
    const vw = window.innerWidth || 0
    const lines: string[] = []
    for (const child of Array.from(dom.children)) {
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
    const joined = lines.join('\n').trim()
    return joined || undefined
}

function applyDraft(
    nextContent: string,
    mode: 'replace' | 'append' | 'replace_selection' = 'replace',
    options: {review?: boolean, reason?: string} = {},
): {applied: boolean, reviewing?: boolean} {
    if (!editor.isEditable) {
        return {applied: false}
    }
    if (options.review) {
        const {from, to} = editor.state.selection
        const docSize = editor.state.doc.content.size
        const range = mode === 'append'
            ? {from: docSize, to: docSize}
            : mode === 'replace_selection' && from !== to
                ? {from, to}
                : {from: 0, to: docSize}
        const ok = editor.commands.proposeAiDiff({
            ...range,
            suggestedHtml: nextContent,
            reason: options.reason,
        })
        return {applied: ok, reviewing: ok}
    }
    if (mode === 'replace_selection') {
        return {applied: editor.chain().focus().insertContent(nextContent).run()}
    }
    if (mode === 'append') {
        const end = editor.state.doc.content.size
        return {applied: editor.chain().focus().insertContentAt(end, nextContent).run()}
    }
    return {applied: editor.commands.setContent(nextContent, {emitUpdate: true})}
}

function proposeDiff(proposal: AiDiffProposal): boolean {
    return editor.isEditable ? editor.commands.proposeAiDiff(proposal) : false
}

defineExpose({
    focus: () => editor.commands.focus(),
    getSelection,
    getVisibleText,
    applyDraft,
    proposeDiff,
    acceptAllDiffs: () => editor.commands.acceptAllAiDiffs(),
    rejectAllDiffs: () => editor.commands.rejectAllAiDiffs(),
})
</script>

<template>
    <div class="relative flex h-full min-h-0 flex-col">
        <template v-if="!readonly && !fullscreen">
            <RichToolbar class="shrink-0 border-b border-separator" :editor :tools :version :compact="touch" @action="onAction" />
            <AiDiffBar :editor :version />
            <FindBar v-if="finding" class="shrink-0" :editor :version @close="finding = false" />
        </template>
        <div
            class="min-h-0 flex-1 overflow-auto px-4 py-3"
            @mousedown="onEditorMouseDown"
            @scroll="clearSelectionAnchor"
            @contextmenu="onContextMenu"
        >
            <div ref="host" class="h-full [&>.rich-content]:min-h-full" />
        </div>
        <div v-if="uploading && !fullscreen" class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface/60 text-text-2">
            <DooSpin />{{ $L('正在上传文件...') }}
        </div>
        <DooModal v-model:open="fullscreen" fullscreen bare>
            <div class="flex shrink-0 items-center border-b border-separator">
                <RichToolbar class="flex-1" :editor :tools :version :compact="touch" fullscreen @action="onAction" />
                <DooButton class="mr-2 shrink-0" type="primary" size="small" :icon="Check" @click="fullscreen = false">{{ $L('完成') }}</DooButton>
            </div>
            <AiDiffBar :editor :version />
            <FindBar v-if="finding" class="shrink-0" :editor :version @close="finding = false" />
            <div
                class="relative min-h-0 flex-1 overflow-auto px-4 pt-2 pb-[calc(var(--safe-bottom)+16px)]"
                @mousedown="onEditorMouseDown"
                @scroll="clearSelectionAnchor"
                @contextmenu="onContextMenu"
            >
                <div ref="fullHost" class="mx-auto min-h-full max-w-[900px] [&>.rich-content]:min-h-[60vh]" />
                <div v-if="uploading" class="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-surface/60 text-text-2">
                    <DooSpin />{{ $L('正在上传文件...') }}
                </div>
            </div>
        </DooModal>
        <DooModal v-model:open="previewOpen" :title="$L('预览')" :width="900">
            <!-- eslint-disable-next-line vue/no-v-html -- 编辑器按 schema 输出的内容 -->
            <div class="rich-content" @click="onPreviewClick" v-html="previewHtml" />
        </DooModal>
        <ImageBrowser v-model:open="tools.browseOpen.value" v-model="tools.browsed.value" :max="IMAGE_MAX_COUNT" />
        <SelectionAiBar
            fixed
            :visible="selectionAnchor !== null"
            :anchor="selectionAnchor"
            :actions="floatActions"
            :z-index="fullscreen ? 2000 : 60"
            @select="onFloatAction"
        />
    </div>
</template>
