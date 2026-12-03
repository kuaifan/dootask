<script setup lang="ts">
/**
 * 「已记住」卡（AI 员工私聊里的 remember）：AI 自动记下的一条偏好 / 事实
 * - 「删除」先删记忆，再 submit('memory_forget') 把卡片标为已删除
 * - 全部记忆在 AI 应用的「关注与记忆」里查看、清空
 */
import {computed, ref} from 'vue'
import {Brain} from 'lucide-vue-next'
import {toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import DooButton from '@/ui/DooButton.vue'
import DooIcon from '@/ui/DooIcon.vue'
import {deleteMemory} from '../memory'
import type {CardState, MemorySavedData} from './types'

const {data, state, canAct, submit} = defineProps<{
    data: MemorySavedData
    state: CardState | null
    canAct: boolean
    submit: (action: string, params?: Record<string, unknown>) => Promise<void>
}>()

const submitting = ref(false)
const forgotten = computed(() => state?.status === 'forgotten')

async function forget() {
    if (submitting.value || !data.id) {
        return
    }
    submitting.value = true
    try {
        await deleteMemory(data.id)
        await submit('memory_forget')
    } catch (error) {
        toastApiError(error)
    } finally {
        submitting.value = false
    }
}
</script>

<template>
    <div class="flex items-center gap-2 text-sm">
        <DooIcon :icon="Brain" class="shrink-0 text-text-3" />
        <span class="min-w-0 flex-auto" :class="forgotten ? 'text-text-3 line-through' : 'text-text-2'">
            <span class="text-text-3">{{ forgotten ? $L('已删除这条记忆') : $L('已记住') }}：</span>{{ data.content }}
        </span>
        <DooButton v-if="canAct && !forgotten" size="small" :loading="submitting" @click="forget">{{ $L('删除') }}</DooButton>
    </div>
</template>
