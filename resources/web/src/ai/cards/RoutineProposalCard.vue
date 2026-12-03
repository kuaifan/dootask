<script setup lang="ts">
/**
 * 定时事项提议卡（AI 助手的 propose_routine）：名称、周期、要做的事
 * - 「创建」建一个自定义主动消息，再 submit('routine_create') 把卡片标为已创建；「取消」标为已取消
 * - 建好后在 AI 应用的「主动消息」里修改、暂停
 */
import {computed, ref} from 'vue'
import {CircleCheck} from 'lucide-vue-next'
import {toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import DooButton from '@/ui/DooButton.vue'
import DooIcon from '@/ui/DooIcon.vue'
import {toast} from '@/ui/toast'
import {saveProactiveCustom, scheduleText} from '../proactive'
import type {CardState, RoutineProposalData} from './types'

const {data, state, canAct, submit} = defineProps<{
    data: RoutineProposalData
    state: CardState | null
    canAct: boolean
    submit: (action: string, params?: Record<string, unknown>) => Promise<void>
}>()

const submitting = ref(false)
const status = computed(() => state?.status ?? '')
const when = computed(() => data.schedule ? scheduleText(data.schedule) : '')

async function act(run: () => Promise<void>) {
    if (submitting.value) {
        return
    }
    submitting.value = true
    try {
        await run()
    } catch (error) {
        toastApiError(error)
    } finally {
        submitting.value = false
    }
}

function create() {
    void act(async () => {
        if (!data.schedule) {
            return
        }
        const item = await saveProactiveCustom({title: data.title ?? '', prompt: data.prompt ?? '', schedule: data.schedule, enabled: true})
        await submit('routine_create', {trigger_id: item.id})
        toast.success($L('创建成功'))
    })
}

function dismiss() {
    void act(() => submit('dismiss'))
}
</script>

<template>
    <div class="text-sm">
        <div class="flex items-baseline gap-2">
            <span class="min-w-0 truncate font-medium text-text">{{ data.title }}</span>
            <span class="shrink-0 text-xs text-text-3 tabular-nums">{{ when }}</span>
        </div>
        <div class="mt-1 line-clamp-4 text-xs whitespace-pre-wrap text-text-2">{{ data.prompt }}</div>
        <div class="mt-2 flex items-center justify-end gap-2">
            <template v-if="status === 'created'">
                <DooIcon :icon="CircleCheck" solid class="text-success" />
                <span class="text-xs text-text-3">{{ $L('已创建，可在「应用 → AI → 主动消息」里修改') }}</span>
            </template>
            <span v-else-if="status === 'dismissed'" class="text-xs text-text-3">{{ $L('已取消') }}</span>
            <template v-else-if="canAct">
                <DooButton size="small" :disabled="submitting" @click="dismiss">{{ $L('取消') }}</DooButton>
                <DooButton size="small" type="primary" :loading="submitting" :disabled="!data.schedule" @click="create">{{ $L('创建') }}</DooButton>
            </template>
        </div>
    </div>
</template>
