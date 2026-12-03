<script setup lang="ts">
/**
 * 日报 / 周报草稿卡（主动消息）：完成、未完成几项，汇报对象沿用上一次
 * - 「提交」按草稿直接调汇报接口，再 submit('report_submit') 把卡片标为已提交；没有汇报对象时只能打开修改
 * - 「打开修改」把草稿带进新增汇报页，在那里提交（卡片不变）
 */
import {computed, ref} from 'vue'
import {CircleCheck} from 'lucide-vue-next'
import {toastApiError} from '@/api/feedback'
import type {DootaskLinkType} from '@/app/dootask-link'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import DooButton from '@/ui/DooButton.vue'
import DooIcon from '@/ui/DooIcon.vue'
import {toast} from '@/ui/toast'
import {reportDraftOf, storeReportDraft} from './report-draft'
import type {CardState, ReportDraftData} from './types'

const {data, state, canAct, submit, beforeNavigate} = defineProps<{
    data: ReportDraftData
    state: CardState | null
    canAct: boolean
    submit: (action: string, params?: Record<string, unknown>) => Promise<void>
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const submitting = ref(false)
const status = computed(() => state?.status ?? '')
const receivers = computed(() => data.receivers ?? [])

function edit() {
    beforeNavigate?.('link')
    runCommand('report.draft', reportDraftOf(data))
}

function openReports() {
    beforeNavigate?.('link')
    runCommand('report.open', 'my')
}

async function store() {
    if (submitting.value) {
        return
    }
    submitting.value = true
    try {
        const {id, msg} = await storeReportDraft(data)
        await submit('report_submit', {report_id: id})
        toast.success(msg)
    } catch (error) {
        toastApiError(error)
    } finally {
        submitting.value = false
    }
}
</script>

<template>
    <div class="text-sm">
        <div class="truncate font-medium text-text">{{ data.title }}</div>
        <div class="mt-1 text-xs text-text-3">
            {{ $L('完成(*)项，未完成(*)项', data.counts?.done ?? 0, data.counts?.unfinished ?? 0) }}
        </div>
        <div class="mt-1 truncate text-xs text-text-3">
            {{ $L('汇报对象') }}：{{ receivers.length > 0 ? receivers.map(item => item.nickname).join(', ') : $L('未选择') }}
        </div>
        <div class="mt-2 flex items-center justify-end gap-2">
            <template v-if="status === 'submitted'">
                <DooIcon :icon="CircleCheck" solid class="text-success" />
                <span class="text-xs text-text-3">{{ $L('已提交') }}</span>
                <DooButton size="small" @click="openReports">{{ $L('查看') }}</DooButton>
            </template>
            <template v-else-if="canAct">
                <DooButton size="small" :disabled="submitting" @click="edit">{{ $L('打开修改') }}</DooButton>
                <DooButton v-if="receivers.length > 0" size="small" type="primary" :loading="submitting" @click="store">{{ $L('提交') }}</DooButton>
            </template>
        </div>
    </div>
</template>
