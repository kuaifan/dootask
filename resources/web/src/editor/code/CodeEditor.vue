<script setup lang="ts">
/**
 * 代码 / 纯文本编辑器（Ace，脚本在站点 js/ace/，用到才加载）：铺满父元素
 * - 按文件名、扩展名选语法模式（见 modes.ts）；VS Code 键位
 * - 主题跟随深浅色（浅色 chrome，深色 dracula-dark）
 * - Ctrl / ⌘ + S emit save；支持只读、自动换行
 * - 加载失败显示"组件加载失败！"
 */
import {onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from 'vue'
import {$L} from '@/i18n'
import {originUrl} from '@/platform/url'
import {themeName} from '@/system/theme'
import {loadScript} from '@/utils/load-script'
import {aceMode} from './modes'

interface AceEditor {
    getValue(): string
    setValue(value: string, cursor?: number): void
    setTheme(theme: string): void
    setReadOnly(readonly: boolean): void
    destroy(): void
    session: {setMode(mode: string): void, setUseWrapMode(wrap: boolean): void}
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
const loading = ref(true)
const failed = ref(false)

let editor: AceEditor | null = null
let destroyed = false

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
        <div ref="container" class="absolute! inset-0 size-full" />
        <div v-if="loading" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
        <DooAlert v-else-if="failed" class="absolute top-1/2 left-1/2 -translate-1/2" type="danger" show-icon>{{ $L('组件加载失败！') }}</DooAlert>
    </div>
</template>
