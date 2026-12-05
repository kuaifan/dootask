<script setup lang="ts">
/**
 * 图表编辑器（drawio，嵌入模式的 iframe）：铺满父元素
 * - 网页加载站点的 drawio/webapp/，Electron 用客户端自带的资源
 * - 只读时用 lightbox 模式、不显示编辑界面；标题、主题、语言在打开时定下
 * - 协议：init 后发 load（带 xml，开自动保存）；load 时没有内容就发 template 让用户选模板；autosave 回传 xml；save emit save
 * - 外面改了内容（重新加载、还原）再发一次 load
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import {notifyEditorSelectionChange, type EditorSelection} from '@/ai/editor-bridge'
import {aiEditorFloatActions, triggerSelectionAiAction} from '@/ai/editor-menu'
import SelectionAiBar, {type SelectionAiAction, type SelectionAnchor} from '@/ai/SelectionAiBar.vue'
import {languageName} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {isElectron} from '@/platform/env'
import {apiUrl, originUrl} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import {themeName} from '@/system/theme'
import {useTouch} from '@/ui/viewport'
import type {FileContentData} from './content'
import FileFrame from './FileFrame.vue'

const {title = '', readonly = false} = defineProps<{
    title?: string
    readonly?: boolean
}>()

const model = defineModel<FileContentData>({required: true})

const emit = defineEmits<{
    save: []
}>()

const frame = useTemplateRef<InstanceType<typeof FileFrame>>('frame')
const microApps = useMicroAppStore()
const touch = useTouch()
const loading = ref(true)
const selection = ref<EditorSelection | undefined>(undefined)
const selectionAnchor = ref<SelectionAnchor | null>(null)
/** 最近一次发给 / 收到 drawio 的内容，相同的不再发 */
let synced = ''

const floatActions = computed(() => aiEditorFloatActions('drawio', {readonly}))
const floatBarVisible = computed(() => !touch.value && !!selectionAnchor.value && !!selection.value?.text && floatActions.value.length > 0)

function parseSelection(raw: unknown): EditorSelection | undefined {
    if (!raw || typeof raw !== 'object') {
        return undefined
    }
    const obj = raw as Record<string, unknown>
    const text = typeof obj['text'] === 'string' ? obj['text'].trim() : ''
    if (!text) {
        return undefined
    }
    const label = typeof obj['label'] === 'string' && obj['label'].trim() ? obj['label'].trim() : undefined
    return {text, ...label ? {label} : {}}
}

function parseAnchor(raw: unknown): SelectionAnchor | null {
    if (!raw || typeof raw !== 'object') {
        return null
    }
    const obj = raw as Record<string, unknown>
    const x = Number(obj['x'])
    const topY = Number(obj['topY'])
    const bottomY = Number(obj['bottomY'])
    const b = obj['bounds'] as Record<string, unknown> | undefined
    if (!Number.isFinite(x) || !Number.isFinite(topY) || !Number.isFinite(bottomY) || !b) {
        return null
    }
    const left = Number(b['left'])
    const top = Number(b['top'])
    const right = Number(b['right'])
    const bottom = Number(b['bottom'])
    if (!Number.isFinite(left) || !Number.isFinite(top) || !Number.isFinite(right) || !Number.isFinite(bottom)) {
        return null
    }
    return {x, topY, bottomY, bounds: {left, top, right, bottom}}
}

function sendConfig() {
    frame.value?.post(JSON.stringify({
        action: 'dootaskConfig',
        aiEnabled: microApps.assistantVisible,
        lang: languageName === 'zh-CHT' ? 'zh-tw' : languageName,
    }))
}

function onFloatAction(action: SelectionAiAction) {
    selectionAnchor.value = null
    triggerSelectionAiAction(action)
}

/** 创建时定下来（改了要重载 iframe，会丢掉撤销记录） */
const src = (() => {
    const query = new URLSearchParams({
        title,
        chrome: readonly ? '0' : '1',
        lightbox: readonly ? '1' : '0',
        ui: themeName.value === 'dark' ? 'dark' : 'kennedy',
        lang: languageName === 'zh-CHT' ? 'zh-tw' : languageName,
        offline: '1',
        pwa: '0',
        embed: '1',
        noLangIcon: '1',
        noExitBtn: '1',
        noSaveBtn: '1',
        saveAndExit: '0',
        spin: '1',
        proto: 'json',
    })
    return isElectron ? originUrl(`drawio/webapp/index.html?${query}`) : apiUrl(`../drawio/webapp/?${query}`)
})()

function sendContent() {
    synced = JSON.stringify(model.value)
    frame.value?.post(JSON.stringify({action: 'load', autosave: 1, xml: model.value['xml']}))
}

function onMessage(data: Record<string, unknown>) {
    switch (data['event']) {
        case 'init':
            loading.value = false
            sendConfig()
            sendContent()
            break
        case 'load':
            sendConfig()
            if (model.value['xml'] === undefined) {
                frame.value?.post(JSON.stringify({action: 'template'}))
            }
            break
        case 'autosave': {
            const next = {xml: data['xml'] as string}
            synced = JSON.stringify(next)
            model.value = next
            break
        }
        case 'save':
            emit('save')
            break
        case 'dootaskSelection': {
            selection.value = parseSelection(data['selection'])
            notifyEditorSelectionChange()
            selectionAnchor.value = selection.value ? parseAnchor(data['rect']) : null
            break
        }
        case 'dootaskSelectionClear':
            selectionAnchor.value = null
            break
        case 'dootaskAiMenu': {
            selectionAnchor.value = null
            const nextSel = parseSelection(data['selection'])
            if (nextSel) {
                selection.value = nextSel
                notifyEditorSelectionChange()
            }
            const prompt = typeof data['prompt'] === 'string' ? data['prompt'].trim() : ''
            runCommand('ai.open', {
                prompt: prompt || undefined,
                send: Boolean(prompt) && data['autoSend'] === true,
            })
            break
        }
    }
}

watch(model, value => {
    if (!loading.value && JSON.stringify(value) !== synced) {
        sendContent()
    }
})
watch(() => microApps.assistantVisible, () => {
    if (!loading.value) {
        sendConfig()
    }
})

defineExpose({
    getSelection: () => selection.value,
})
</script>

<template>
    <div class="relative size-full">
        <FileFrame ref="frame" :src @message="onMessage" />
        <SelectionAiBar
            :visible="floatBarVisible"
            :anchor="selectionAnchor"
            :actions="floatActions"
            :z-index="20"
            @select="onFloatAction"
        />
        <div v-if="loading" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
    </div>
</template>
