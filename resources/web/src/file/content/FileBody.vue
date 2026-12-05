<script setup lang="ts">
/**
 * 文件内容区：按类型选编辑器（编辑与只读预览共用），高度占满父元素
 * - 文本：md 用 Markdown 编辑器，只读时用 Markdown 预览；其他用富文本编辑器
 * - 图表（drawio）、思维导图、代码 / 纯文本（Ace）、Office（OnlyOffice；分享码、历史版本用于取文档）
 * - 编辑器内部的保存快捷键 emit save
 * - exportMind(type)：思维导图导出 PNG / PDF（文件名取文件名）
 */
import {computed, useTemplateRef} from 'vue'
import type {DraftApplyMode, EditorSelection} from '@/ai/editor-bridge'
import {MarkdownEditor, MarkdownPreview, RichEditor} from '@/editor'
import CodeEditor from '@/editor/code/CodeEditor.vue'
import {fileFullName} from '../list'
import type {FileItem} from '../store'
import {isOffice, type FileContentData} from './content'
import DrawioEditor from './DrawioEditor.vue'
import FileOffice from './FileOffice.vue'
import MindEditor from './MindEditor.vue'

const {file, readonly = false, code = '', historyId = 0} = defineProps<{
    file: Pick<FileItem, 'id' | 'name' | 'ext' | 'type'>
    readonly?: boolean
    /** 分享码、历史版本：Office 按它们取文档 */
    code?: string
    historyId?: number
}>()

const data = defineModel<FileContentData>({required: true})

const emit = defineEmits<{
    save: []
}>()

const mind = useTemplateRef<InstanceType<typeof MindEditor>>('mind')
const drawio = useTemplateRef<InstanceType<typeof DrawioEditor>>('drawio')
const rich = useTemplateRef<InstanceType<typeof RichEditor>>('rich')
const markdown = useTemplateRef<InstanceType<typeof MarkdownEditor>>('markdown')
const codeEditor = useTemplateRef<InstanceType<typeof CodeEditor>>('codeEditor')
const office = useTemplateRef<InstanceType<typeof FileOffice>>('office')

const text = computed({
    get: () => data.value.content ?? '',
    set: content => data.value = {...data.value, content},
})

function getSelection(): EditorSelection | undefined {
    if (file.type === 'document') {
        return data.value.type === 'md' ? markdown.value?.getSelection() : rich.value?.getSelection()
    }
    if (file.type === 'code' || file.type === 'txt') {
        return codeEditor.value?.getSelection()
    }
    if (isOffice(file.type)) {
        return office.value?.getSelection()
    }
    if (file.type === 'mind') {
        return mind.value?.getSelection()
    }
    if (file.type === 'drawio') {
        return drawio.value?.getSelection()
    }
    return undefined
}

function getVisibleText(): string | undefined {
    if (file.type === 'document') {
        return data.value.type === 'md' ? markdown.value?.getVisibleText() : rich.value?.getVisibleText()
    }
    if (file.type === 'code' || file.type === 'txt') {
        return codeEditor.value?.getVisibleText()
    }
    if (isOffice(file.type)) {
        return office.value?.getVisibleText()
    }
    return undefined
}

async function getLiveState() {
    if (isOffice(file.type) && office.value) {
        return await office.value.getLiveState() ?? null
    }
    return null
}

function execOfficeAction(cmd: string, params?: Record<string, unknown>) {
    if (!isOffice(file.type) || !office.value) {
        return Promise.reject(new Error('当前打开的不是 Office 编辑器'))
    }
    return office.value.execOfficeAction(cmd, params)
}

function applyDraft(
    content: string,
    mode: DraftApplyMode = 'replace',
    options: {review?: boolean, reason?: string} = {},
): {applied: boolean, reviewing?: boolean} | Promise<{applied: boolean, reviewing?: boolean}> {
    if (readonly) {
        return {applied: false}
    }
    if (isOffice(file.type) && office.value) {
        return office.value.applyDraft(content, mode, options)
    }
    if (file.type === 'document' && data.value.type !== 'md' && rich.value) {
        return rich.value.applyDraft(content, mode, options)
    }
    if (mode === 'replace_selection') {
        if (file.type === 'document' && data.value.type === 'md' && markdown.value) {
            return {applied: markdown.value.replaceSelection(content)}
        }
        if ((file.type === 'code' || file.type === 'txt') && codeEditor.value) {
            return {applied: codeEditor.value.replaceSelection(content)}
        }
    }
    if (file.type === 'document' || file.type === 'code' || file.type === 'txt') {
        const current = data.value.content ?? ''
        const next = mode === 'append' ? (current ? `${current}\n${content}` : content) : content
        data.value = {...data.value, content: next}
        return {applied: true}
    }
    return {applied: false}
}

defineExpose({
    exportMind: (type: 'png' | 'pdf') => mind.value?.exportImage(type, file.name),
    getSelection,
    getVisibleText,
    getLiveState,
    execOfficeAction,
    applyDraft,
})
</script>

<template>
    <template v-if="file.type === 'document'">
        <template v-if="data.type === 'md'">
            <MarkdownPreview v-if="readonly" class="h-full overflow-auto px-8 py-4" :content="text" />
            <MarkdownEditor v-else ref="markdown" v-model="text" @save="emit('save')" />
        </template>
        <RichEditor v-else ref="rich" v-model="text" :readonly @save="emit('save')" />
    </template>
    <DrawioEditor v-else-if="file.type === 'drawio'" ref="drawio" v-model="data" :title="file.name" :readonly @save="emit('save')" />
    <MindEditor v-else-if="file.type === 'mind'" ref="mind" v-model="data" :readonly @save="emit('save')" />
    <CodeEditor v-else-if="file.type === 'code' || file.type === 'txt'" ref="codeEditor" v-model="text" :name="fileFullName(file)" :ext="file.ext" :readonly @save="emit('save')" />
    <FileOffice v-else-if="isOffice(file.type)" ref="office" :file :code :history-id :readonly />
</template>
