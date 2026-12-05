<script setup lang="ts">
/**
 * 文件已更新卡：展示 AI 修改后的文件摘要，提供「打开文件」与「撤销修改」确定性按钮
 */
import {computed, ref} from 'vue'
import {FileCheck2, Undo2} from 'lucide-vue-next'
import {toastApiError} from '@/api/feedback'
import type {DootaskLinkType} from '@/app/dootask-link'
import {goForward} from '@/app/navigation'
import {rollbackAiFile} from '@/file/content/content'
import {useFileStore} from '@/file/store'
import {$L} from '@/i18n'
import DooButton from '@/ui/DooButton.vue'
import DooIcon from '@/ui/DooIcon.vue'
import {toast} from '@/ui/toast'
import type {CardState, FileUpdatedData} from './types'

const {data, state, canAct, submit, beforeNavigate} = defineProps<{
    data: FileUpdatedData
    state: CardState | null
    canAct: boolean
    submit: (action: string, params?: Record<string, unknown>) => Promise<void>
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const store = useFileStore()
const submitting = ref(false)

const rolledBack = computed(() => state?.status === 'rolled_back')
const canRollback = computed(() => canAct && !rolledBack.value && Boolean(data.file_id) && Boolean(data.prev_version_id))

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

async function rollback() {
    if (submitting.value || !data.file_id || !data.prev_version_id) {
        return
    }
    submitting.value = true
    try {
        const {data: res, msg} = await rollbackAiFile(data.file_id, data.prev_version_id)
        await submit('file_rollback', {version_id: res.version_id})
        toast.success(msg)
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
            <div class="flex min-w-0 items-center gap-1.5 font-medium text-text">
                <DooIcon :icon="FileCheck2" class="shrink-0 text-primary" />
                <span class="truncate">{{ data.name || `#${data.file_id}` }}</span>
            </div>
            <div class="flex shrink-0 items-center gap-1.5 text-xs tabular-nums">
                <span v-if="(data.added_lines ?? 0) > 0" class="text-success-text">+{{ data.added_lines }}</span>
                <span v-if="(data.removed_lines ?? 0) > 0" class="text-danger-text">-{{ data.removed_lines }}</span>
            </div>
        </div>
        <p v-if="data.summary" class="text-xs text-text-2">{{ data.summary }}</p>
        <div class="flex items-center justify-between gap-2 pt-0.5">
            <span v-if="rolledBack" class="text-xs text-text-3">{{ $L('已撤销本次修改') }}</span>
            <span v-else class="text-xs text-text-3">{{ $L('AI 已更新此文件') }}</span>
            <div class="flex shrink-0 items-center gap-2">
                <DooButton size="small" @click="openFile">{{ $L('打开文件') }}</DooButton>
                <DooButton
                    v-if="canRollback"
                    size="small"
                    :icon="Undo2"
                    :loading="submitting"
                    @click="rollback"
                >
                    {{ $L('撤销修改') }}
                </DooButton>
            </div>
        </div>
    </div>
</template>
