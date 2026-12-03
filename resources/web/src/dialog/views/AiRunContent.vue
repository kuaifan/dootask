<script setup lang="ts">
/**
 * 机器人的 AI 回复（msg.ai，判定见 ai-run.ts）：思考、工具、计划、确认、正文、结果卡片
 * - 服务端状态进行中时订阅 Run 事件流实时显示（阶段以事件流为准，比消息推送及时）；结束后以消息里保存的 parts 为准
 * - 状态行：等待确认 / 还没内容时"正在处理..." / 有内容后每 5 秒随机换一句提示（不连续重复），文字左侧点阵（同 AI 助手）、换句交叉淡化
 * - 发起人点状态行确认后停止生成；确认与卡片动作也只有发起人能操作
 * - 结束后：出错显示错误、停止显示"已停止"；主动消息给发起人显示来源和「不再提醒这类」
 * - 发起人今天快用完找这个员工的次数时，当天的回复下面提示还剩几次
 * - 宽度：有片段时至少 220px，含执行过程时固定 560px（避免生成中宽度抖动）
 */
import {computed, onScopeDispose, ref, watch} from 'vue'
import {get, post} from '@/api/client'
import {alertApiError, toastApiError} from '@/api/feedback'
import type {AiRun} from '@/ai/agent'
import MatrixLoader from '@/ai/MatrixLoader.vue'
import MessageParts from '@/ai/MessageParts.vue'
import {quotaText} from '@/ai/quota'
import type {AiPart, ConfirmPart} from '@/ai/protocol'
import {watchRun, type RunPhase} from '@/ai/run-watcher'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {dialog} from '@/ui/dialog'
import {useUserStore} from '@/user/store'
import {aiErrorText, isAiRunActive, type DialogAiRun} from '../ai-run'
import ProactiveFooter from './ProactiveFooter.vue'

const {messageId, ai, self, createdAt} = defineProps<{
    messageId: number
    ai: DialogAiRun
    self: boolean
    createdAt?: string
}>()

const TIP_INTERVAL = 5000
const TIP_COUNT = 10

const user = useUserStore()
const liveParts = ref<AiPart[]>([])
const livePhase = ref<RunPhase | ''>('')
const confirmingId = ref('')
const tipIndex = ref(0)
let watcher: {close: () => void} | null = null
let subscribing = false
let disposed = false

const serverActive = computed(() => isAiRunActive(ai.status))
const status = computed(() => serverActive.value && livePhase.value ? livePhase.value : ai.status)
const active = computed(() => isAiRunActive(status.value))
const isInitiator = computed(() => !!ai.initiator && ai.initiator === user.userId)
const parts = computed(() => {
    const saved = ai.parts ?? []
    if (serverActive.value) {
        return liveParts.value.length > 0 ? liveParts.value : saved
    }
    return saved.length > 0 ? saved : liveParts.value
})
const quota = computed(() => isInitiator.value && !active.value ? quotaText(ai.quota_left, createdAt) : '')
const hasProcess = computed(() => parts.value.some(part => part.type === 'reasoning' || part.type === 'tool'))
const cardContext = computed(() => ({dialogMsgId: messageId, canAct: !!ai.project_id || isInitiator.value}))
const rotating = computed(() => active.value && status.value !== 'waiting_confirm' && parts.value.length > 0)
const statusText = computed(() => {
    if (status.value === 'waiting_confirm') {
        return $L('等待确认')
    }
    if (!rotating.value) {
        return $L('正在处理...')
    }
    return [
        $L('执行中...'), $L('正在分析...'), $L('深入思考中...'), $L('梳理思路中...'), $L('正在整理...'),
        $L('正在查阅资料...'), $L('组织语言中...'), $L('推敲细节中...'), $L('反复斟酌中...'), $L('正在核对信息...'),
    ][tipIndex.value % TIP_COUNT]
})

let tipTimer: ReturnType<typeof setInterval> | undefined
watch(rotating, value => {
    clearInterval(tipTimer)
    if (!value) {
        return
    }
    tipIndex.value = 0
    tipTimer = setInterval(() => {
        const next = Math.floor(Math.random() * (TIP_COUNT - 1))
        tipIndex.value = next >= tipIndex.value ? next + 1 : next
    }, TIP_INTERVAL)
}, {immediate: true})

async function subscribe() {
    if (watcher || subscribing) {
        return
    }
    subscribing = true
    let run: AiRun | null = null
    try {
        run = (await get<AiRun | null>('assistant/run/stream', {dialog_msg_id: messageId})).data
    } catch (error) {
        console.warn('[aiRun] stream', error)
    } finally {
        subscribing = false
    }
    if (!run?.events_url || !serverActive.value || disposed) {
        return
    }
    const current = watchRun({
        url: apiUrl(`../${run.events_url.replace(/^\//, '')}`),
        onParts: value => liveParts.value = value,
        onPhase: phase => livePhase.value = phase,
        // 事件流结束（完成 / 断开）；最终内容由消息推送更新，仍在进行中时（确认后恢复）再订阅
        onDone: () => {
            if (watcher === current) {
                watcher = null
            }
        },
    })
    watcher = current
}

function unsubscribe() {
    watcher?.close()
    watcher = null
    livePhase.value = ''
}

watch(serverActive, value => value ? void subscribe() : unsubscribe(), {immediate: true})

onScopeDispose(() => {
    disposed = true
    clearInterval(tipTimer)
    unsubscribe()
})

async function onConfirm(confirm: ConfirmPart, approved: boolean) {
    if (confirmingId.value) {
        return
    }
    confirmingId.value = confirm.id
    try {
        await post('assistant/resume', {dialog_msg_id: messageId, confirm_id: confirm.id, approved: approved ? 1 : 0})
        void subscribe()
    } catch (error) {
        alertApiError(error)
    } finally {
        confirmingId.value = ''
    }
}

function onStatusClick(event: MouseEvent) {
    if (!isInitiator.value) {
        return
    }
    event.stopPropagation()
    void dialog.confirm({
        content: $L('确定要停止生成吗？'),
        okType: 'danger',
        onOk: () => post('assistant/cancel', {dialog_msg_id: messageId}).catch(toastApiError),
    })
}
</script>

<template>
    <div class="max-w-140" :class="[{'min-w-[min(--spacing(55),100%)]': parts.length > 0}, hasProcess && 'w-140 max-w-full']">
        <MessageParts
            v-if="parts.length"
            :parts="parts"
            :live="active"
            :can-confirm="isInitiator"
            :confirming="confirmingId"
            :card-context="cardContext"
            @confirm="onConfirm"
        />
        <div
            v-if="active"
            class="flex min-h-5.5 items-center text-[13px] not-first:mt-2"
            :class="[self ? 'text-on-accent/70' : 'text-text-3', isInitiator && 'cursor-pointer']"
            :title="isInitiator ? $L('停止') : undefined"
            @click="onStatusClick"
        >
            <MatrixLoader class="mr-1.5" />
            <span class="inline-grid">
                <Transition enter-from-class="opacity-0" leave-to-class="opacity-0" enter-active-class="transition-opacity duration-500" leave-active-class="transition-opacity duration-500">
                    <span :key="statusText" class="col-start-1 row-start-1 whitespace-nowrap">{{ statusText }}</span>
                </Transition>
            </span>
        </div>
        <div v-else-if="status === 'error'" class="text-[13px] not-first:mt-2" :class="self ? 'text-on-accent' : 'text-danger-text'">{{ aiErrorText(ai.error) }}</div>
        <div v-else-if="status === 'cancelled'" class="flex min-h-5.5 items-center text-[13px] not-first:mt-2" :class="self ? 'text-on-accent/70' : 'text-text-3'">{{ $L('已停止') }}</div>
        <ProactiveFooter v-if="ai.proactive && (ai.project_id || isInitiator) && !active" :proactive="ai.proactive" :project="!!ai.project_id" />
        <div v-if="quota" class="text-[12px] not-first:mt-2" :class="self ? 'text-on-accent/70' : 'text-text-3'">{{ quota }}</div>
    </div>
</template>
