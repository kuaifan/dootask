<script setup lang="ts">
/**
 * 文件的 Office 编辑器：按文件（或分享码）取文档标识（file/content 带 only_update_at，形如 id-更新时间戳，历史版本再加后缀）
 * - 只读或历史版本为查看模式，否则可编辑（保存回调到这个文件）
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import type {DraftApplyMode} from '@/ai/editor-bridge'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {officeDocumentKey} from '@/editor/office/office'
import OfficeEditor from '@/editor/office/OfficeEditor.vue'
import type {FileItem} from '../store'

const {file, code = '', historyId = 0, readonly = false} = defineProps<{
    file: Pick<FileItem, 'id' | 'name' | 'ext' | 'type'>
    code?: string
    historyId?: number
    readonly?: boolean
}>()

const editor = useTemplateRef<InstanceType<typeof OfficeEditor>>('editor')
const documentKey = ref('')

const source = computed(() => code || file.id)
const url = computed(() => `file/content/?id=${source.value}${historyId > 0 ? `&history_id=${historyId}` : ''}`)

watch([source, () => historyId], async ([id, history]) => {
    documentKey.value = ''
    try {
        const {data} = await get<{id: number, update_at: string}>('file/content', {id, only_update_at: 'yes'})
        if (id === source.value && history === historyId) {
            documentKey.value = officeDocumentKey(data, history)
        }
    } catch (error) {
        alertApiError(error)
    }
}, {immediate: true})

defineExpose({
    isBridgeReady: () => editor.value?.isBridgeReady() ?? false,
    getSelection: () => editor.value?.getSelection(),
    getVisibleText: () => editor.value?.getVisibleText(),
    getLiveState: () => editor.value?.getLiveState(),
    execOfficeAction: (cmd: string, params?: Record<string, unknown>) => {
        if (!editor.value) {
            return Promise.reject(new Error('Office 编辑器尚未加载完成'))
        }
        return editor.value.execOfficeAction(cmd, params)
    },
    applyDraft: (content: string, mode?: DraftApplyMode, options?: {review?: boolean}) => {
        if (!editor.value) {
            return Promise.resolve({applied: false})
        }
        return editor.value.applyDraft(content, mode, options)
    },
})
</script>

<template>
    <OfficeEditor
        v-if="documentKey"
        ref="editor"
        :type="file.type"
        :name="file.name"
        :ext="file.ext"
        :url
        :document-key
        :callback-id="readonly || historyId > 0 ? undefined : file.id"
    />
</template>
