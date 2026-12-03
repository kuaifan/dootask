<script setup lang="ts">
/**
 * AI 助手消息列表：按"问题 + 回复"一轮一轮显示
 * - 骨架：会话加载中且还没有消息时（浮窗对话）
 * - 加载更早的消息：保持当前阅读位置
 * - 问题：图片缩略图（点开预览）、文字超过 4 行折叠（点击展开）；最后一轮且不忙时可编辑（回车重新发送，Shift+回车换行，Esc 取消）
 * - 回复：片段（见 MessageParts.vue）、状态（失败可重试、已停止、等待确认）、应用、模型名
 * - 完成的回复：复制（优先复制展示文本）、有帮助 / 没帮助（再点取消；没帮助可填原因）、重新生成（最后一轮）、时间
 * - 今天快用完找 AI 助手的次数时，当天的回复下面提示还剩几次
 * - 新内容到达时，原本就在底部（60px 内）才跟到底部
 */
import {nextTick, ref, useTemplateRef, watch} from 'vue'
import {Copy, LoaderCircle, Pencil, RotateCw, ThumbsDown, ThumbsUp} from 'lucide-vue-next'
import {copyText} from '@/app/copy'
import type {DootaskLinkType} from '@/app/dootask-link'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import DooButton from '@/ui/DooButton.vue'
import DooIcon from '@/ui/DooIcon.vue'
import DooInput from '@/ui/DooInput.vue'
import ReverseList, {type ReverseListExpose} from '@/ui/ReverseList.vue'
import {toast} from '@/ui/toast'
import type {AiChatMessage, AiFeedback, AiTurn} from './agent'
import {composeInput} from './compose'
import MatrixLoader from './MatrixLoader.vue'
import MessageParts from './MessageParts.vue'
import {isActiveStatus, partsEmpty, partsText, type ConfirmPart} from './protocol'
import {quotaText} from './quota'
import {formatReplyTime} from './time'

const {turns, busy, skeleton = false, hasMore = false, loadingMore = false, confirmingId = '', showApply, applyText, displayText, onLoadMore, beforeNavigate, flush = false, dialogMessages = false} = defineProps<{
    turns: AiTurn[]
    busy: boolean
    skeleton?: boolean
    hasMore?: boolean
    loadingMore?: boolean
    /** 加载更早的消息 */
    onLoadMore?: () => Promise<void>
    /** 底部不留空（小窗口：输入区自己留了上边距） */
    flush?: boolean
    /** 正在提交的确认 ID */
    confirmingId?: string
    showApply: boolean
    applyText: string
    /** 回复的展示文本（生成类的 onRender），没有时为 null */
    displayText: (turn: AiTurn) => string | null
    modelLabel: (model: string) => string
    /** 消息是私聊消息（浮窗）：卡片动作按私聊消息 ID 记 */
    dialogMessages?: boolean
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const emit = defineEmits<{
    edit: [turn: AiTurn, text: string]
    regenerate: [turn: AiTurn]
    apply: [turn: AiTurn]
    confirm: [message: AiChatMessage, confirm: ConfirmPart, approved: boolean]
    feedback: [message: AiChatMessage, value: AiFeedback, reason?: string]
}>()

const list = useTemplateRef<ReverseListExpose>('list')
let loadingOlder = false

/** 滚到接近顶部时加载更早的会话 */
async function loadOlder() {
    if (loadingOlder || loadingMore || !onLoadMore) {
        return
    }
    loadingOlder = true
    try {
        await onLoadMore()
    } finally {
        loadingOlder = false
    }
}

function scrollToBottom() {
    list.value?.scrollToBottom()
}

defineExpose({scrollToBottom})

// ==================== 问题 ====================

const expandedQuestions = ref(new Set<number>())

/** 触屏没有悬停：点过的问题才显示编辑图标，再点收起 */
const tappedKey = ref('')

/** 点问题气泡：展开 / 收起长问题，触屏上同时显示 / 隐藏编辑图标 */
function tapQuestion(id: number, key: string) {
    const next = new Set(expandedQuestions.value)
    if (!next.delete(id)) {
        next.add(id)
    }
    expandedQuestions.value = next
    tappedKey.value = tappedKey.value === key ? '' : key
}

function userImages(message: AiChatMessage): string[] {
    return message.parts.flatMap(part => part.type === 'image' && part.url ? [part.url] : [])
}

function previewImage(list: string[], index: number) {
    runCommand('media.preview', {index, list: list.map(src => ({src, width: 0, height: 0}))})
}

const editingKey = ref('')
const editingText = ref('')
const editInput = useTemplateRef<InstanceType<typeof DooInput>>('editInput')

function startEdit(turn: AiTurn) {
    editingKey.value = turn.key
    editingText.value = composeInput(turn.user)
    void nextTick(() => editInput.value?.focus({cursor: 'end'}))
}

function cancelEdit() {
    editingKey.value = ''
}

function submitEdit(turn: AiTurn) {
    const text = editingText.value.trim()
    // 带图片的问题可以只留图片
    if (!text && !(turn.user && userImages(turn.user).length > 0)) {
        toast.warning($L('请输入问题'))
        return
    }
    cancelEdit()
    emit('edit', turn, text)
}

function onEditEnter(event: KeyboardEvent, turn: AiTurn) {
    if (event.shiftKey) {
        return
    }
    event.preventDefault()
    submitEdit(turn)
}

watch(() => busy, value => {
    if (value) {
        cancelEdit()
    }
})

// ==================== 回复 ====================

function replyText(turn: AiTurn): string {
    return displayText(turn) ?? (turn.assistant ? partsText(turn.assistant.parts) : '')
}

function replyQuota(message: AiChatMessage): string {
    return isActiveStatus(message.status) ? '' : quotaText(message.quota_left, message.created_at)
}

/** 回复完成后可「应用此内容」 */
function canApply(turn: AiTurn): boolean {
    return showApply && turn.assistant?.status === 'done' && !!replyText(turn)
}

function copyReply(turn: AiTurn) {
    const text = replyText(turn)
    if (text) {
        void copyText(text)
    }
}

const reasonId = ref(0)
const reasonText = ref('')
const reasonInput = useTemplateRef<InstanceType<typeof DooInput>>('reasonInput')

function onFeedback(message: AiChatMessage, value: AiFeedback) {
    const next = message.feedback === value ? '' : value
    emit('feedback', message, next)
    if (next === 'dislike') {
        reasonId.value = message.id
        reasonText.value = ''
        void nextTick(() => reasonInput.value?.focus())
    } else if (reasonId.value === message.id) {
        reasonId.value = 0
    }
}

function submitReason(message: AiChatMessage) {
    const reason = reasonText.value.trim()
    if (!reason) {
        return
    }
    reasonId.value = 0
    emit('feedback', message, 'dislike', reason)
    toast.success($L('感谢反馈'))
}

const ICON_BUTTON = 'flex size-7 cursor-pointer items-center justify-center rounded-md text-[15px] text-text-3 transition-colors hover:bg-fill hover:text-text-2'
</script>

<template>
    <!-- 没有消息：欢迎页 / 加载骨架，普通滚动 -->
    <div v-if="turns.length === 0" class="min-h-0 flex-1 overflow-y-auto px-4" :class="!flush && 'pb-3'">
        <slot name="empty" />
        <div v-if="skeleton" class="flex animate-pulse flex-col gap-6 py-3">
            <div v-for="n in 2" :key="n" class="flex flex-col gap-2.5">
                <div class="ml-auto h-8 w-2/5 rounded-2xl bg-skeleton" />
                <div class="h-3.5 w-11/12 rounded-sm bg-skeleton" />
                <div class="h-3.5 w-4/5 rounded-sm bg-skeleton" />
                <div class="h-3.5 w-1/2 rounded-sm bg-skeleton" />
            </div>
        </div>
    </div>
    <!-- 有消息：和会话窗口一样从底部起排（column-reverse），打开即在最新处，加载更早的、流式输出、图片撑高都不跳 -->
    <ReverseList
        v-else
        ref="list"
        :items="turns"
        :item-key="turn => turn.key"
        :has-older="hasMore"
        class="min-h-0 flex-1"
        @load-older="loadOlder"
    >
        <template #top>
            <div v-if="hasMore" class="flex justify-center py-2">
                <DooIcon :icon="LoaderCircle" class="animate-spin text-text-3" />
            </div>
        </template>
        <template #default="{item: turn}">
            <div class="px-4 py-3">
                <!-- 问题 -->
                <div v-if="turn.user" class="group/question flex flex-col items-end gap-1.5">
                    <div v-if="editingKey === turn.key" class="w-full rounded-2xl border border-primary bg-surface px-3 pt-2 pb-2">
                        <DooInput
                            ref="editInput"
                            v-model="editingText"
                            type="textarea"
                            plain
                            :autosize="{minRows: 1, maxRows: 6}"
                            :maxlength="2000"
                            class="text-sm leading-5.5"
                            @enter="onEditEnter($event, turn)"
                            @keydown.esc.prevent="cancelEdit"
                        />
                        <div class="mt-1.5 flex justify-end gap-2">
                            <DooButton size="small" @click="cancelEdit">{{ $L('取消') }}</DooButton>
                            <DooButton type="primary" size="small" @click="submitEdit(turn)">{{ $L('发送') }}</DooButton>
                        </div>
                    </div>
                    <template v-else>
                        <div v-if="userImages(turn.user).length" class="flex max-w-[85%] flex-wrap justify-end gap-1.5">
                            <img
                                v-for="(src, index) in userImages(turn.user)"
                                :key="index"
                                :src="src"
                                alt=""
                                class="size-16 cursor-zoom-in rounded-lg border border-border object-cover"
                                @click="previewImage(userImages(turn.user), index)"
                            >
                        </div>
                        <!-- 整行撑满：气泡的 85% 才按消息区宽度算；编辑图标贴底并和最后一行文字居中（气泡下内边距 8px + 半行 11px − 半个图标 14px） -->
                        <div v-if="partsText(turn.user.parts)" class="flex w-full items-end justify-end">
                            <button
                                v-if="turn.isLast && !busy"
                                type="button"
                                class="mr-1 mb-1.25 shrink-0 opacity-0 transition-opacity group-hover/question:opacity-100"
                                :class="[ICON_BUTTON, tappedKey === turn.key ? 'pointer-coarse:opacity-100' : 'pointer-coarse:pointer-events-none']"
                                :aria-label="$L('编辑问题')"
                                :title="$L('编辑问题')"
                                @click="startEdit(turn)"
                            >
                                <DooIcon :icon="Pencil" />
                            </button>
                            <div
                                class="max-w-[85%] cursor-pointer rounded-2xl rounded-tr-sm bg-fill px-3.5 py-2 text-sm leading-5.5 break-words whitespace-pre-wrap text-text"
                                :class="!expandedQuestions.has(turn.user.id) && 'line-clamp-4'"
                                @click="tapQuestion(turn.user.id, turn.key)"
                            >
                                {{ composeInput(turn.user) || partsText(turn.user.parts) }}
                            </div>
                        </div>
                    </template>
                </div>

                <!-- 回复 -->
                <div v-if="turn.assistant" class="mt-3 text-sm leading-6 break-words text-text">
                    <MessageParts
                        v-if="!partsEmpty(turn.assistant.parts) || displayText(turn)"
                        :parts="turn.assistant.parts"
                        :live="isActiveStatus(turn.assistant.status)"
                        :display-text="displayText(turn)"
                        :can-confirm="true"
                        :confirming="confirmingId"
                        :card-context="dialogMessages ? {dialogMsgId: turn.assistant.id, canAct: true} : {messageId: turn.assistant.id, canAct: true}"
                        :before-navigate="beforeNavigate"
                        @confirm="(confirm, approved) => emit('confirm', turn.assistant!, confirm, approved)"
                    />
                    <div v-else class="text-text-3">
                        {{ turn.assistant.status === 'error' ? (turn.assistant.error ? $L(turn.assistant.error) : $L('发送失败')) : turn.assistant.status === 'cancelled' ? $L('已停止') : $L('等待 AI 回复...') }}
                    </div>
                    <div v-if="turn.assistant.status === 'error' && turn.assistant.error && !partsEmpty(turn.assistant.parts)" class="mt-2 text-danger">
                        {{ $L(turn.assistant.error) }}
                    </div>

                    <!-- 状态 -->
                    <div class="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-3" :class="canApply(turn) ? 'mt-3' : 'mt-2'">
                        <template v-if="turn.assistant.status === 'error'">
                            <span class="text-danger">{{ $L('发送失败') }}</span>
                            <button v-if="turn.isLast && !busy" type="button" class="cursor-pointer text-primary hover:underline" @click="emit('regenerate', turn)">
                                {{ $L('重试') }}
                            </button>
                        </template>
                        <span v-else-if="turn.assistant.status === 'cancelled'">{{ $L('已停止') }}</span>
                        <span v-else-if="isActiveStatus(turn.assistant.status)" class="flex items-center gap-1.5">
                            <MatrixLoader />
                            <template v-if="turn.assistant.status === 'waiting_confirm'">{{ $L('等待确认') }}</template>
                        </span>
                        <span v-if="turn.assistant.model">{{ modelLabel(turn.assistant.model) }}</span>
                        <span class="flex-1" />
                        <DooButton
                            v-if="canApply(turn)"
                            type="primary"
                            size="small"
                            :loading="turn.assistant.applyLoading"
                            @click="emit('apply', turn)"
                        >
                            {{ applyText }}
                        </DooButton>
                    </div>

                    <!-- 反馈 -->
                    <div v-if="turn.assistant.status === 'done' && replyText(turn)" class="mt-1 flex items-center gap-0.5 text-xs text-text-3">
                        <button type="button" :class="ICON_BUTTON" :aria-label="$L('复制')" :title="$L('复制')" @click="copyReply(turn)">
                            <DooIcon :icon="Copy" />
                        </button>
                        <button
                            type="button"
                            :class="[ICON_BUTTON, turn.assistant.feedback === 'like' && 'text-primary!']"
                            :aria-label="$L('有帮助')"
                            :title="$L('有帮助')"
                            @click="onFeedback(turn.assistant, 'like')"
                        >
                            <DooIcon :icon="ThumbsUp" :fill="turn.assistant.feedback === 'like'" />
                        </button>
                        <button
                            type="button"
                            :class="[ICON_BUTTON, turn.assistant.feedback === 'dislike' && 'text-primary!']"
                            :aria-label="$L('没帮助')"
                            :title="$L('没帮助')"
                            @click="onFeedback(turn.assistant, 'dislike')"
                        >
                            <DooIcon :icon="ThumbsDown" :fill="turn.assistant.feedback === 'dislike'" />
                        </button>
                        <button v-if="turn.isLast && !busy" type="button" :class="ICON_BUTTON" :aria-label="$L('重新生成')" :title="$L('重新生成')" @click="emit('regenerate', turn)">
                            <DooIcon :icon="RotateCw" />
                        </button>
                        <span v-if="turn.assistant.created_at" class="ml-1.5 tabular-nums" :title="turn.assistant.created_at">{{ formatReplyTime(turn.assistant.created_at) }}</span>
                    </div>
                    <div v-if="replyQuota(turn.assistant)" class="mt-1 text-xs text-text-3">{{ replyQuota(turn.assistant) }}</div>
                    <div v-if="reasonId === turn.assistant.id" class="mt-1.5 flex items-center gap-2">
                        <DooInput
                            ref="reasonInput"
                            v-model="reasonText"
                            size="small"
                            class="min-w-0 flex-1"
                            :maxlength="500"
                            :placeholder="$L('哪里没帮助？（可选）')"
                            @enter="submitReason(turn.assistant)"
                        />
                        <DooButton size="small" @click="reasonId = 0">{{ $L('跳过') }}</DooButton>
                        <DooButton type="primary" size="small" :disabled="!reasonText.trim()" @click="submitReason(turn.assistant)">{{ $L('提交') }}</DooButton>
                    </div>
                </div>
            </div>
        </template>
        <template v-if="!flush" #bottom>
            <div class="h-3" />
        </template>
    </ReverseList>
</template>
