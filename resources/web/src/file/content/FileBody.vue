<script setup lang="ts">
/**
 * 文件内容区：按类型选编辑器（编辑与只读预览共用），高度占满父元素
 * - 文本：md 用 Markdown 编辑器，只读时用 Markdown 预览；其他用富文本编辑器
 * - 图表（drawio）、思维导图、代码 / 纯文本（Ace）、Office（OnlyOffice；分享码、历史版本用于取文档）
 * - 编辑器内部的保存快捷键 emit save
 * - exportMind(type)：思维导图导出 PNG / PDF（文件名取文件名）
 */
import {computed, useTemplateRef} from 'vue'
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

const text = computed({
    get: () => data.value.content ?? '',
    set: content => data.value = {...data.value, content},
})

defineExpose({
    exportMind: (type: 'png' | 'pdf') => mind.value?.exportImage(type, file.name),
})
</script>

<template>
    <template v-if="file.type === 'document'">
        <template v-if="data.type === 'md'">
            <MarkdownPreview v-if="readonly" class="h-full overflow-auto px-8 py-4" :content="text" />
            <MarkdownEditor v-else v-model="text" @save="emit('save')" />
        </template>
        <RichEditor v-else v-model="text" :readonly @save="emit('save')" />
    </template>
    <DrawioEditor v-else-if="file.type === 'drawio'" v-model="data" :title="file.name" :readonly @save="emit('save')" />
    <MindEditor v-else-if="file.type === 'mind'" ref="mind" v-model="data" :readonly @save="emit('save')" />
    <CodeEditor v-else-if="file.type === 'code' || file.type === 'txt'" v-model="text" :name="fileFullName(file)" :ext="file.ext" :readonly @save="emit('save')" />
    <FileOffice v-else-if="isOffice(file.type)" :file :code :history-id :readonly />
</template>
