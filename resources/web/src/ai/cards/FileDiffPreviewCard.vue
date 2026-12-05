<script setup lang="ts">
/**
 * 文件差异预览卡：展示 AI 建议的文件修改 diff，支持确认应用（写盘或写入编辑器草稿）或取消
 * - 点击「应用修改」后调确定性接口（file/ai/patch 或 applyActiveEditorDraft），成功后 submit('file_apply') 写回卡片状态
 */
import {computed, ref} from 'vue'
import {ChevronDown, ChevronRight, CircleCheck, FileDiff} from 'lucide-vue-next'
import {toastApiError} from '@/api/feedback'
import type {DootaskLinkType} from '@/app/dootask-link'
import {goForward} from '@/app/navigation'
import {patchAiFile} from '@/file/content/content'
import {useFileStore} from '@/file/store'
import {$L} from '@/i18n'
import DooButton from '@/ui/DooButton.vue'
import DooIcon from '@/ui/DooIcon.vue'
import {toast} from '@/ui/toast'
import {applyActiveEditorDraft} from '../editor-bridge'
import type {CardState, FileDiffPreviewData} from './types'

const {data, state, canAct, submit, beforeNavigate} = defineProps<{
    data: FileDiffPreviewData
    state: CardState | null
    canAct: boolean
    submit: (action: string, params?: Record<string, unknown>) => Promise<void>
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const store = useFileStore()
const submitting = ref(false)
const expanded = ref(true)

const status = computed(() => state?.status ?? '')
const actionable = computed(() => canAct && !status.value)
const diffLines = computed(() => (data.diff?.unified ?? '').split('\n').filter(Boolean))
const added = computed(() => data.diff?.added_lines ?? 0)
const removed = computed(() => data.diff?.removed_lines ?? 0)

function lineClass(line: string): string {
    if (line.startsWith('@@')) {
        return 'text-info-text'
    }
    if (line.startsWith('+')) {
        return 'bg-success-bg/60 text-success-text'
    }
    if (line.startsWith('-')) {
        return 'bg-danger-bg/60 text-danger-text'
    }
    return 'text-text-2'
}

async function openFile() {
    const id = data.file_id
    if (!id) {
        return
    }
    beforeNavigate?.('file')
    try {
        const file = await store.loadOne(id)
        goForward({name: 'manage-file', params: {folderId: file.pid, fileId: id}})
    } catch {
        goForward({name: 'single-file', params: {codeOrFileId: id}})
    }
}

async function apply() {
    if (submitting.value || !data.file_id) {
        return
    }
    submitting.value = true
    try {
        if (data.target === 'draft' && typeof data.draft_content === 'string') {
            applyActiveEditorDraft({
                entity_type: 'file',
                entity_id: data.file_id,
                content: data.draft_content,
                mode: data.draft_mode ?? 'replace',
            })
            await submit('file_apply', {applied_mode: 'draft'})
            toast.success($L('已应用到编辑器草稿'))
            return
        }
        const {data: res, msg} = await patchAiFile({
            id: data.file_id,
            base_version_id: Number(data.base_version_id ?? 0),
            operations: data.operations ?? [],
            summary: data.summary ?? '',
        })
        await submit('file_apply', {version_id: res.version_id, applied_mode: 'save'})
        toast.success(msg)
    } catch (error) {
        toastApiError(error)
    } finally {
        submitting.value = false
    }
}

async function dismiss() {
    if (submitting.value) {
        return
    }
    submitting.value = true
    try {
        await submit('dismiss')
    } catch (error) {
        toastApiError(error)
    } finally {
        submitting.value = false
    }
}
</script>

<template>
    <div class="space-y-2 text-sm">
        <div class="flex items-center justify-between gap-2">
            <button
                type="button"
                class="flex min-w-0 cursor-pointer items-center gap-1.5 text-left font-medium text-text hover:text-link"
                @click="openFile"
            >
                <DooIcon :icon="FileDiff" class="shrink-0 text-primary" />
                <span class="truncate">{{ data.name || `#${data.file_id}` }}</span>
            </button>
            <div class="flex shrink-0 items-center gap-1.5 text-xs tabular-nums">
                <span v-if="added > 0" class="text-success-text">+{{ added }}</span>
                <span v-if="removed > 0" class="text-danger-text">-{{ removed }}</span>
                <button
                    v-if="diffLines.length > 0"
                    type="button"
                    class="flex cursor-pointer items-center text-text-3 hover:text-text"
                    @click="expanded = !expanded"
                >
                    <DooIcon :icon="expanded ? ChevronDown : ChevronRight" />
                </button>
            </div>
        </div>
        <p v-if="data.summary" class="text-xs text-text-2">{{ data.summary }}</p>
        <div
            v-if="expanded && diffLines.length > 0"
            class="max-h-52 overflow-auto rounded-lg border border-separator bg-surface px-2.5 py-2 font-mono text-xs leading-5"
        >
            <div v-for="(line, idx) in diffLines" :key="idx" class="whitespace-pre-wrap break-all px-1" :class="lineClass(line)">
                {{ line }}
            </div>
        </div>
        <div v-if="status === 'applied'" class="flex items-center gap-1.5 text-xs text-success-text">
            <DooIcon :icon="CircleCheck" />
            <span>{{ state?.applied_mode === 'draft' ? $L('已应用到编辑器草稿') : $L('已应用修改') }}</span>
        </div>
        <div v-else-if="status === 'dismissed'" class="text-xs text-text-3">{{ $L('已取消') }}</div>
        <div v-else-if="actionable" class="flex items-center justify-end gap-2 pt-1">
            <DooButton size="small" :disabled="submitting" @click="dismiss">{{ $L('取消') }}</DooButton>
            <DooButton size="small" type="primary" :loading="submitting" @click="apply">{{ $L('应用修改') }}</DooButton>
        </div>
    </div>
</template>
