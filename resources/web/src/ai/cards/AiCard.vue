<script setup lang="ts">
/**
 * AI 结果卡片：按 part.card 分发（task_list 任务列表、batch_preview 批量预览、report_draft 汇报草稿、routine_proposal 定时事项提议、followup 跟进、project_risk 项目风险、memory_saved 已记住），不认识的按 fallback 显示 Markdown
 * - 默认浅灰底；外层 provide(cardRaisedKey, true) 时白底（聊天气泡里）
 * - 卡片动作的结果用 assistant/card/action 写回服务端；返回的卡片状态先存本地，消息刷新后以 part.state 为准
 */
import {computed, inject, ref} from 'vue'
import {post} from '@/api/client'
import type {DootaskLinkType} from '@/app/dootask-link'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import type {CardPart} from '../protocol'
import BatchPreviewCard from './BatchPreviewCard.vue'
import FileDiffPreviewCard from './FileDiffPreviewCard.vue'
import FileUpdatedCard from './FileUpdatedCard.vue'
import FollowupCard from './FollowupCard.vue'
import MemorySavedCard from './MemorySavedCard.vue'
import ProjectRiskCard from './ProjectRiskCard.vue'
import ReportDraftCard from './ReportDraftCard.vue'
import RoutineProposalCard from './RoutineProposalCard.vue'
import TaskListCard from './TaskListCard.vue'
import {
    cardRaisedKey, type BatchPreviewData, type CardContext, type CardState, type FileDiffPreviewData, type FileUpdatedData,
    type FollowupData, type MemorySavedData, type ProjectRiskData, type ReportDraftData, type RoutineProposalData, type TaskListData,
} from './types'

const {part, context, beforeNavigate} = defineProps<{
    part: CardPart
    context: CardContext
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const raised = inject(cardRaisedKey, false)

const localState = ref<CardState | null>(null)
const state = computed(() => (part.state as CardState | undefined) || localState.value)
const data = computed(() => (part.data ?? {}) as Record<string, unknown>)

async function submit(action: string, params: Record<string, unknown> = {}) {
    const result = await post<{state?: CardState}>('assistant/card/action', {
        message_id: context.messageId,
        dialog_msg_id: context.dialogMsgId,
        card_id: part.id,
        action,
        ...params,
    })
    localState.value = result.data.state ?? null
}
</script>

<template>
    <div class="rounded-xl px-3 py-2.5" :class="raised ? 'bg-surface' : 'bg-fill-hover'">
        <div v-if="part.title" class="mb-1.5 text-sm font-medium text-text">{{ part.title }}</div>
        <TaskListCard v-if="part.card === 'task_list'" :tasks="(data as TaskListData).tasks ?? []" :before-navigate="beforeNavigate" />
        <BatchPreviewCard
            v-else-if="part.card === 'batch_preview'"
            :data="data as BatchPreviewData"
            :state="state"
            :can-act="context.canAct"
            :submit="submit"
            :before-navigate="beforeNavigate"
        />
        <ReportDraftCard
            v-else-if="part.card === 'report_draft'"
            :data="data as ReportDraftData"
            :state="state"
            :can-act="context.canAct"
            :submit="submit"
            :before-navigate="beforeNavigate"
        />
        <RoutineProposalCard
            v-else-if="part.card === 'routine_proposal'"
            :data="data as RoutineProposalData"
            :state="state"
            :can-act="context.canAct"
            :submit="submit"
        />
        <FollowupCard
            v-else-if="part.card === 'followup'"
            :data="data as FollowupData"
            :state="state"
            :can-act="context.canAct"
            :submit="submit"
            :before-navigate="beforeNavigate"
        />
        <ProjectRiskCard
            v-else-if="part.card === 'project_risk'"
            :data="data as ProjectRiskData"
            :state="state"
            :can-act="context.canAct"
            :submit="submit"
            :before-navigate="beforeNavigate"
        />
        <MemorySavedCard
            v-else-if="part.card === 'memory_saved'"
            :data="data as MemorySavedData"
            :state="state"
            :can-act="context.canAct"
            :submit="submit"
        />
        <FileDiffPreviewCard
            v-else-if="part.card === 'file_diff_preview'"
            :data="data as FileDiffPreviewData"
            :state="state"
            :can-act="context.canAct"
            :submit="submit"
            :before-navigate="beforeNavigate"
        />
        <FileUpdatedCard
            v-else-if="part.card === 'file_updated'"
            :data="data as FileUpdatedData"
            :state="state"
            :can-act="context.canAct"
            :submit="submit"
            :before-navigate="beforeNavigate"
        />
        <MarkdownView v-else :text="String(part.fallback ?? '')" :before-navigate="beforeNavigate" />
    </div>
</template>
