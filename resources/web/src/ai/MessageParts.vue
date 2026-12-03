<script setup lang="ts">
/**
 * 一轮回复的片段（块的整理见 blocks.ts）
 * - 执行过程：连续的思考与工具收成一组，生成中展开、结束后收起；进行中每秒刷新已用时长；组收起时组内各行一并收起
 * - 带确认的工具：单独一行，待确认时下方是确认面板（高风险标记、摘要、对象清单、取消 / 确认执行；不是发起人显示等待）
 * - 执行计划：显示进度，全部完成后收起
 * - 结果卡片、正文（任务列表 + Markdown）
 */
import {computed, onScopeDispose, reactive, ref, watch} from 'vue'
import {ChevronDown, ChevronRight, Circle, CircleAlert, CircleCheck, CircleMinus, CircleX, LoaderCircle} from 'lucide-vue-next'
import type {DootaskLinkType} from '@/app/dootask-link'
import {$L} from '@/i18n'
import DooButton from '@/ui/DooButton.vue'
import DooIcon from '@/ui/DooIcon.vue'
import {buildBlocks, confirmTargets, formatElapsed, formatToolArgs, toolState, type AiBlock, type ProcessItem, type ToolState} from './blocks'
import AiCard from './cards/AiCard.vue'
import type {CardContext} from './cards/types'
import type {AiPart, ConfirmPart} from './protocol'
import RichText from './RichText.vue'

const {parts, live, displayText = null, canConfirm, confirming = '', cardContext, beforeNavigate} = defineProps<{
    parts: AiPart[]
    live: boolean
    /** 替换全部正文的展示文本（生成类的 onRender） */
    displayText?: string | null
    canConfirm: boolean
    /** 正在提交的确认 ID */
    confirming?: string
    cardContext: CardContext
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const emit = defineEmits<{
    confirm: [confirm: ConfirmPart, approved: boolean]
}>()

type ProcessBlock = Extract<AiBlock, {type: 'process'}>

const blocks = computed(() => buildBlocks(parts, live, displayText))

// ==================== 展开 ====================

const expanded = reactive(new Map<string, boolean>())

function isExpanded(key: string, fallback = false) {
    return expanded.get(key) ?? fallback
}

function toggle(key: string, fallback = false) {
    expanded.set(key, !isExpanded(key, fallback))
}

function collapseRows(block: ProcessBlock) {
    for (const item of block.items) {
        expanded.delete(`row:${item.key}`)
    }
}

function toggleProcess(block: ProcessBlock) {
    const open = !isExpanded(block.key, block.live)
    expanded.set(block.key, open)
    if (!open) {
        collapseRows(block)
    }
}

// 生成结束自动收起时，组内各行也一并收起
watch(blocks, list => {
    for (const block of list) {
        if (block.type === 'process' && !isExpanded(block.key, block.live)) {
            collapseRows(block)
        }
    }
})

// ==================== 已用时长 ====================

const now = ref(Date.now())
const seenAt = new Map<string, number>()
let ticker: ReturnType<typeof setInterval> | undefined

watch(() => blocks.value.some(block => block.type === 'process' && block.live), active => {
    clearInterval(ticker)
    if (active) {
        now.value = Date.now()
        ticker = setInterval(() => {
            now.value = Date.now()
        }, 1000)
    }
}, {immediate: true})

onScopeDispose(() => clearInterval(ticker))

/** 组开始时间：首项的开始时间（毫秒）；旧数据没有时以首次看到为准 */
function processStart(block: ProcessBlock) {
    if (block.startedAt) {
        return block.startedAt
    }
    if (!seenAt.has(block.key)) {
        seenAt.set(block.key, Date.now())
    }
    return seenAt.get(block.key)!
}

function processTitle(block: ProcessBlock) {
    if (block.live) {
        const elapsed = now.value - processStart(block)
        return elapsed < 1000 ? $L('正在执行中') : `${$L('正在执行中')} · ${formatElapsed(elapsed)}`
    }
    // 只有 1 项或没有工具时显示"已处理"；有失败时总是显示工具执行情况
    if (block.toolCount > 0 && (block.items.length > 1 || block.failedCount > 0)) {
        return block.failedCount > 0
            ? $L('执行工具 (*) 次，其中 (*) 次失败', block.toolCount, block.failedCount)
            : $L('执行工具 (*) 次', block.toolCount)
    }
    return $L('已处理')
}

// ==================== 行 ====================

function rowState(item: ProcessItem): ToolState {
    if (item.kind === 'reasoning') {
        return item.live ? 'running' : 'done'
    }
    return toolState(item.part, item.confirm, live)
}

function rowName(item: ProcessItem) {
    if (item.kind === 'reasoning') {
        return item.live ? $L('思考中') : $L('已思考')
    }
    return item.part.title || item.part.name
}

const PRE = 'max-h-60 overflow-auto rounded-md bg-fill px-2.5 py-2 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-text-2'

const STATE_ICON = {
    confirming: {icon: CircleAlert, class: 'text-warning'},
    running: {icon: LoaderCircle, class: 'animate-spin text-text-3'},
    error: {icon: CircleX, class: 'text-danger'},
    skipped: {icon: CircleMinus, class: 'text-text-4'},
    done: {icon: CircleCheck, class: 'text-success'},
} as const

function confirmTitle(status: string) {
    switch (status) {
        case 'approved':
            return $L('已确认执行')
        case 'rejected':
            return $L('已取消')
        case 'expired':
            return $L('确认已过期')
        default:
            return $L('需要你确认')
    }
}
</script>

<template>
    <div class="flex min-w-0 flex-col gap-2.5">
        <template v-for="block in blocks" :key="block.key">
            <!-- 执行过程 -->
            <div v-if="block.type === 'process'" class="text-[13px] text-text-3">
                <button type="button" class="flex cursor-pointer items-center gap-1 hover:text-text-2" @click="toggleProcess(block)">
                    <span>{{ processTitle(block) }}</span>
                    <DooIcon :icon="ChevronDown" class="transition-transform" :class="!isExpanded(block.key, block.live) && '-rotate-90'" />
                </button>
                <div v-if="isExpanded(block.key, block.live)" class="mt-1.5 flex max-h-72 flex-col-reverse overflow-y-auto border-l border-border pl-3">
                    <div class="flex flex-col gap-1">
                        <div v-for="item in block.items" :key="item.key" class="min-w-0">
                            <button type="button" class="flex w-full min-w-0 cursor-pointer items-center gap-1.5 text-left hover:text-text-2" @click="toggle(`row:${item.key}`)">
                                <DooIcon :icon="STATE_ICON[rowState(item)].icon" :solid="rowState(item) !== 'running'" class="shrink-0" :class="STATE_ICON[rowState(item)].class" />
                                <span class="shrink-0 text-text-2">{{ rowName(item) }}</span>
                                <span v-if="item.summary" class="truncate">· {{ item.summary }}</span>
                            </button>
                            <div v-if="isExpanded(`row:${item.key}`)" class="mt-1 mb-1.5 ml-5 flex flex-col gap-1.5">
                                <pre v-if="item.kind === 'reasoning'" :class="PRE">{{ item.part.text }}</pre>
                                <template v-else>
                                    <pre v-if="item.part.args" :class="PRE">{{ formatToolArgs(item.part.args) }}</pre>
                                    <pre v-if="item.part.result" :class="PRE">{{ item.part.result }}</pre>
                                </template>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <!-- 带确认的工具 -->
            <div v-else-if="block.type === 'tool'" class="text-[13px] text-text-3">
                <button type="button" class="flex w-full min-w-0 cursor-pointer items-center gap-1.5 text-left hover:text-text-2" @click="toggle(`row:${block.item.key}`)">
                    <DooIcon
                        :icon="STATE_ICON[toolState(block.item.part, block.item.confirm, live)].icon"
                        :solid="toolState(block.item.part, block.item.confirm, live) !== 'running'"
                        class="shrink-0"
                        :class="STATE_ICON[toolState(block.item.part, block.item.confirm, live)].class"
                    />
                    <span class="shrink-0 text-text-2">{{ block.item.part.title || block.item.part.name }}</span>
                    <span v-if="block.item.part.risk === 'danger'" class="shrink-0 rounded bg-danger/10 px-1 text-xs text-danger">{{ $L('高风险') }}</span>
                    <span v-if="block.item.confirm.status !== 'pending'" class="shrink-0 rounded bg-fill px-1 text-xs">{{ confirmTitle(block.item.confirm.status) }}</span>
                    <span v-if="block.item.summary" class="truncate">· {{ block.item.summary }}</span>
                </button>
                <div v-if="isExpanded(`row:${block.item.key}`)" class="mt-1 ml-5 flex flex-col gap-1.5">
                    <pre v-if="block.item.part.args" :class="PRE">{{ formatToolArgs(block.item.part.args) }}</pre>
                    <pre v-if="block.item.part.result" :class="PRE">{{ block.item.part.result }}</pre>
                </div>
                <div v-if="block.item.confirm.status === 'pending'" class="mt-2 rounded-xl border border-warning/40 bg-warning/5 px-3 py-2.5 text-sm text-text">
                    <div class="break-words whitespace-pre-wrap">{{ block.item.confirm.summary }}</div>
                    <ul v-if="confirmTargets(block.item.confirm).length" class="mt-1.5 list-disc pl-5 text-[13px] text-text-2">
                        <li v-for="(target, index) in confirmTargets(block.item.confirm)" :key="index" class="break-all">{{ target }}</li>
                    </ul>
                    <div class="mt-2.5 flex items-center justify-end gap-2">
                        <template v-if="canConfirm">
                            <DooButton size="small" :disabled="!!confirming" @click="emit('confirm', block.item.confirm, false)">{{ $L('取消') }}</DooButton>
                            <DooButton
                                size="small"
                                type="danger"
                                :loading="confirming === block.item.confirm.id"
                                :disabled="!!confirming"
                                @click="emit('confirm', block.item.confirm, true)"
                            >
                                {{ $L('确认执行') }}
                            </DooButton>
                        </template>
                        <span v-else class="text-xs text-text-3">{{ $L('等待发起人确认') }}</span>
                    </div>
                </div>
            </div>

            <!-- 执行计划 -->
            <div v-else-if="block.type === 'step'" class="text-[13px] text-text-3">
                <button type="button" class="flex cursor-pointer items-center gap-1 hover:text-text-2" @click="toggle(block.key, !block.finished)">
                    <DooIcon v-if="block.finished" :icon="CircleCheck" solid class="text-success" />
                    <span>{{ $L('执行计划') }} {{ block.completed }}/{{ block.items.length }}</span>
                    <DooIcon :icon="ChevronRight" class="transition-transform" :class="isExpanded(block.key, !block.finished) && 'rotate-90'" />
                </button>
                <div v-if="isExpanded(block.key, !block.finished)" class="mt-1.5 flex flex-col gap-1 pl-1">
                    <div
                        v-for="(item, index) in block.items"
                        :key="index"
                        class="flex items-start gap-1.5"
                        :class="item.status === 'completed' ? 'text-text-3 line-through' : item.status === 'in_progress' ? 'text-text' : 'text-text-2'"
                    >
                        <DooIcon v-if="item.status === 'completed'" :icon="CircleCheck" solid class="mt-0.5 shrink-0 text-success" />
                        <DooIcon v-else-if="item.status === 'in_progress'" :icon="LoaderCircle" class="mt-0.5 shrink-0 animate-spin text-primary" />
                        <DooIcon v-else :icon="Circle" class="mt-0.5 shrink-0 text-text-4" />
                        <span class="min-w-0 break-words">{{ item.content }}</span>
                    </div>
                </div>
            </div>

            <!-- 找不到对应工具行的确认（旧数据） -->
            <div v-else-if="block.type === 'confirm'" class="rounded-xl border px-3 py-2.5 text-sm" :class="block.part.status === 'pending' ? 'border-warning/40 bg-warning/5' : 'border-border'">
                <div class="flex items-center gap-1.5 font-medium">
                    <DooIcon :icon="CircleAlert" solid class="text-warning" />
                    <span>{{ confirmTitle(block.part.status) }}</span>
                </div>
                <div class="mt-1 break-words whitespace-pre-wrap text-text-2">{{ block.part.summary }}</div>
                <ul v-if="confirmTargets(block.part).length" class="mt-1.5 list-disc pl-5 text-[13px] text-text-2">
                    <li v-for="(target, index) in confirmTargets(block.part)" :key="index" class="break-all">{{ target }}</li>
                </ul>
                <div v-if="block.part.status === 'pending'" class="mt-2.5 flex items-center justify-end gap-2">
                    <template v-if="canConfirm">
                        <DooButton size="small" :disabled="!!confirming" @click="emit('confirm', block.part, false)">{{ $L('取消') }}</DooButton>
                        <DooButton size="small" type="danger" :loading="confirming === block.part.id" :disabled="!!confirming" @click="emit('confirm', block.part, true)">
                            {{ $L('确认执行') }}
                        </DooButton>
                    </template>
                    <span v-else class="text-xs text-text-3">{{ $L('等待发起人确认') }}</span>
                </div>
            </div>

            <AiCard v-else-if="block.type === 'card'" :part="block.part" :context="cardContext" :before-navigate="beforeNavigate" />

            <RichText v-else-if="block.type === 'text'" :text="block.text" :live="block.live" :before-navigate="beforeNavigate" />
        </template>
    </div>
</template>
