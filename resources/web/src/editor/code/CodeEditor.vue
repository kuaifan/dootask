<script setup lang="ts">
/**
 * 代码 / 纯文本编辑器（Ace，脚本在站点 js/ace/，用到才加载）：铺满父元素
 * - 按文件名、扩展名选语法模式（见 modes.ts）；VS Code 键位
 * - 主题跟随深浅色（浅色 chrome，深色 dracula-dark）
 * - Ctrl / ⌘ + S emit save；支持只读、自动换行
 * - 加载失败显示"组件加载失败！"
 */
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from 'vue'
import {useEventListener} from '@vueuse/core'
import {Copy} from 'lucide-vue-next'
import {notifyEditorSelectionChange} from '@/ai/editor-bridge'
import {aiEditorFloatActions, aiEditorMenuItem, runAiEditorMenuCommand, triggerSelectionAiAction} from '@/ai/editor-menu'
import SelectionAiBar, {type SelectionAiAction, type SelectionAnchor} from '@/ai/SelectionAiBar.vue'
import {$L} from '@/i18n'
import {originUrl} from '@/platform/url'
import {themeName} from '@/system/theme'
import {openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {loadScript} from '@/utils/load-script'
import {aceMode} from './modes'

interface AceEditor {
    getValue(): string
    setValue(value: string, cursor?: number): void
    getSelectedText(): string
    insert(text: string): void
    setTheme(theme: string): void
    setReadOnly(readonly: boolean): void
    destroy(): void
    session: {
        setMode(mode: string): void
        setUseWrapMode(wrap: boolean): void
        getLines(firstRow: number, lastRow: number): string[]
    }
    renderer?: {
        getFirstVisibleRow(): number
        getLastVisibleRow(): number
    }
    selection?: {
        on(event: 'changeSelection', handler: () => void): void
    }
    commands: {addCommand(command: {name: string, bindKey: {win: string, mac: string}, exec: () => void, readOnly: boolean}): void}
    on(event: 'change', handler: () => void): void
}

declare global {
    interface Window {
        ace?: {edit(element: HTMLElement, options: Record<string, unknown>): AceEditor}
    }
}

const {name = '', ext = '', readonly = false, wrap = false} = defineProps<{
    /** 完整文件名，用来选语法模式 */
    name?: string
    ext?: string
    readonly?: boolean
    wrap?: boolean
}>()

const model = defineModel<string>({default: ''})

const emit = defineEmits<{
    save: []
}>()

const container = useTemplateRef<HTMLElement>('container')
const touch = useTouch()
const loading = ref(true)
const failed = ref(false)
const selectionAnchor = ref<SelectionAnchor | null>(null)
let pointerDown: {x: number, y: number} | null = null

let editor: AceEditor | null = null
let destroyed = false

const floatActions = computed(() => aiEditorFloatActions('code', {readonly}))

function clearSelectionAnchor() {
    selectionAnchor.value = null
}

function computeAceSelectionRect(mouseEvent?: MouseEvent): {left: number, top: number, right: number, bottom: number} | null {
    const el = container.value
    if (!el) {
        return null
    }
    const markers = Array.from(el.querySelectorAll<HTMLElement>('.ace_marker-layer .ace_selection'))
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    for (const node of markers) {
        const r = node.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) {
            left = Math.min(left, r.left)
            top = Math.min(top, r.top)
            right = Math.max(right, r.right)
            bottom = Math.max(bottom, r.bottom)
        }
    }
    if (Number.isFinite(left) && Number.isFinite(top)) {
        return {left, top, right, bottom}
    }
    if (mouseEvent) {
        const start = pointerDown ?? {x: mouseEvent.clientX, y: mouseEvent.clientY}
        return {
            left: Math.min(start.x, mouseEvent.clientX),
            top: Math.min(start.y, mouseEvent.clientY),
            right: Math.max(start.x, mouseEvent.clientX),
            bottom: Math.max(start.y, mouseEvent.clientY),
        }
    }
    return null
}

function updateSelectionAnchor(mouseEvent?: MouseEvent) {
    if (touch.value || floatActions.value.length === 0 || !getSelection()) {
        selectionAnchor.value = null
        return
    }
    const el = container.value
    if (!el) {
        selectionAnchor.value = null
        return
    }
    const b = el.getBoundingClientRect()
    const rect = computeAceSelectionRect(mouseEvent)
    if (!rect || rect.bottom < b.top || rect.top > b.bottom) {
        selectionAnchor.value = null
        return
    }
    selectionAnchor.value = {
        x: Math.round((rect.left + rect.right) / 2),
        topY: Math.round(rect.top),
        bottomY: Math.round(rect.bottom),
        bounds: {left: b.left, top: b.top, right: b.right, bottom: b.bottom},
    }
}

function onMouseDown(event: MouseEvent) {
    clearSelectionAnchor()
    pointerDown = event.button === 0 ? {x: event.clientX, y: event.clientY} : null
}

function onMouseUp(event: MouseEvent) {
    if (event.button === 0) {
        requestAnimationFrame(() => updateSelectionAnchor(event))
    }
    pointerDown = null
}

function onKeyUp(event: KeyboardEvent) {
    if (event.key === 'Escape') {
        clearSelectionAnchor()
        return
    }
    if (event.shiftKey || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'a')) {
        requestAnimationFrame(() => updateSelectionAnchor())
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

const theme = () => `ace/theme/${themeName.value === 'dark' ? 'dracula-dark' : 'chrome'}`

onMounted(async () => {
    try {
        await loadScript(originUrl('js/ace/ace.js'))
    } catch {
        failed.value = true
        return
    } finally {
        loading.value = false
    }
    if (destroyed || !container.value || !window.ace) {
        return
    }
    editor = window.ace.edit(container.value, {
        wrap,
        showPrintMargin: false,
        readOnly: readonly,
        keyboardHandler: 'ace/keyboard/vscode',
        mode: `ace/mode/${aceMode(name, ext)}`,
        theme: theme(),
    })
    editor.setValue(model.value, -1)
    editor.commands.addCommand({
        name: 'save',
        bindKey: {win: 'Ctrl-S', mac: 'Command-S'},
        exec: () => emit('save'),
        readOnly: false,
    })
    editor.on('change', () => {
        model.value = editor!.getValue()
    })
    editor.selection?.on('changeSelection', () => {
        notifyEditorSelectionChange()
        if (!getSelection()) {
            clearSelectionAnchor()
        }
    })
})

function getSelection(): {text: string} | undefined {
    const text = (editor?.getSelectedText?.() ?? '').trim()
    return text ? {text} : undefined
}

function getVisibleText(): string | undefined {
    if (!editor?.renderer || !editor.session?.getLines) {
        return model.value.trim() || undefined
    }
    const first = Math.max(0, editor.renderer.getFirstVisibleRow())
    const last = Math.max(first, editor.renderer.getLastVisibleRow())
    const lines = editor.session.getLines(first, last)
    if (!lines.length) {
        return undefined
    }
    return lines.map((line, i) => `L${first + i + 1}: ${line}`).join('\n')
}

function replaceSelection(text: string): boolean {
    if (!editor || readonly) {
        return false
    }
    editor.insert(text)
    notifyEditorSelectionChange()
    return true
}

function onContextMenu(event: MouseEvent) {
    clearSelectionAnchor()
    if (touch.value) {
        return
    }
    const selected = getSelection()?.text ?? ''
    const hasSelection = !!selected
    const aiItem = aiEditorMenuItem('code', {readonly, hasSelection})
    if (!aiItem) {
        return
    }
    event.preventDefault()
    event.stopPropagation()
    const target = {x: event.clientX, y: event.clientY}
    // Ace 右键 mousedown 会把焦点切回隐藏 textarea，延迟一拍打开菜单避免触发 focusOutside 立刻关闭
    setTimeout(() => {
        openMenu({
            target,
            items: [
                aiItem,
                {label: $L('复制'), icon: Copy, command: 'copy', disabled: !hasSelection, divided: true},
            ],
            onSelect: ({command}) => {
                if (command === 'copy' && selected) {
                    void navigator.clipboard?.writeText(selected).then(() => toast.success($L('复制成功')))
                    return
                }
                runAiEditorMenuCommand(String(command), 'code', {readonly, hasSelection})
            },
        })
    }, 0)
}

defineExpose({
    getSelection,
    getVisibleText,
    replaceSelection,
})

watch(model, value => {
    if (editor && value !== editor.getValue()) {
        editor.setValue(value, -1)
    }
})
watch(themeName, () => editor?.setTheme(theme()))
watch(() => readonly, value => editor?.setReadOnly(value))
watch(() => wrap, value => editor?.session.setUseWrapMode(value))
watch(() => [name, ext], () => editor?.session.setMode(`ace/mode/${aceMode(name, ext)}`))

onBeforeUnmount(() => {
    destroyed = true
    editor?.destroy()
    editor = null
})
</script>

<template>
    <div class="relative size-full">
        <!-- Ace 注入的非分层 .ace_editor { position: relative } 会压过 Tailwind @layer utilities，用 ! 与 size-full 防止高度塌陷 -->
        <div
            ref="container"
            class="absolute! inset-0 size-full"
            @mousedown.capture="onMouseDown"
            @mouseup.capture="onMouseUp"
            @keyup.capture="onKeyUp"
            @wheel.passive="clearSelectionAnchor"
            @contextmenu.capture="onContextMenu"
        />
        <SelectionAiBar
            fixed
            :visible="selectionAnchor !== null"
            :anchor="selectionAnchor"
            :actions="floatActions"
            :z-index="60"
            @select="onFloatAction"
        />
        <div v-if="loading" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
        <DooAlert v-else-if="failed" class="absolute top-1/2 left-1/2 -translate-1/2" type="danger" show-icon>{{ $L('组件加载失败！') }}</DooAlert>
    </div>
</template>
