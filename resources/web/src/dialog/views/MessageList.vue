<script setup lang="ts">
/**
 * 会话的消息列表（反序列表，见 ui/ReverseList.vue）
 * - 顶部：还有更早的消息时显示加载点，到头了没消息显示"暂无消息"
 * - 打开时记下会话的第一条未读，在它前面插"以下为新消息"；第一条未读在画面上方、或有 @我 时右上角显示定位提示
 * - 画面里的消息：窗口激活且第一页拉完后标已读（节流 100ms），前后有断档时补拉
 * - 离底部超过 500px 或下方有新消息时显示回到底部按钮（带新消息数）；窗口不在最新处时先拉最新一页
 * - WebSocket 重连：最后一条在画面里就重新拉最新消息，否则等滚到底部再拉；加载失败的直接重新加载
 * - 定位到消息：滚过去并抖动一下
 * - 多选：最多 100 条，底部操作栏"转发 / 取消"（外观和高度同单行输入区）；切换会话时退出
 * - 合并转发消息点开右侧抽屉看详情
 * - 消息菜单（MessageMenu.vue）：回复、编辑、撤回占位的重新编辑交给宿主（@reply / @edit / @re-edit，不接就不显示）
 * - 机器人快捷指令（.mark-set / .mark-insert）填进输入框交给宿主（@fill）
 */
import {computed, nextTick, onBeforeUnmount, reactive, ref, shallowRef, useTemplateRef, watch} from 'vue'
import {useThrottleFn} from '@vueuse/core'
import {ChevronDown, ChevronsUp, LoaderCircle} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {windowActive} from '@/platform/window-active'
import {socketState} from '@/realtime/socket'
import {toast} from '@/ui/toast'
import {useUserStore} from '@/user/store'
import ReverseList, {type ReverseListExpose} from '@/ui/ReverseList.vue'
import Forwarder from '../forward/Forwarder.vue'
import {toggleEmoji} from '../message-actions'
import {useMessageList} from '../message-list'
import {positionHint, type MessageType} from '../message-rows'
import {useMessageStore} from '../messages'
import {markRead} from '../read'
import {useDialogStore} from '../store'
import type {DialogMessage} from '../types'
import {provideMessageList, type FillMode} from './context'
import EmojiUsers from './EmojiUsers.vue'
import MergeForwardDrawer from './MergeForwardDrawer.vue'
import MessageItem from './MessageItem.vue'
import MessageMenu from './MessageMenu.vue'

const {dialogId, msgId = 0, flush = false, compact, onReply, onEdit, onReEdit, onMention, onFill} = defineProps<{
    dialogId: number
    /** 回复列表：只显示这条消息和它的回复 */
    msgId?: number
    /** 嵌在任务详情右侧：横屏时消息右边留白收窄、多选操作栏贴住右下角，同宿主输入区（见 DialogWindow 的 flush） */
    flush?: boolean
    /** 紧凑留白：'compact' 为 12px（聊天浮窗），'medium' 为 16px（独立窗口 / 回复抽屉），默认横屏消息 32px、多选栏 24px */
    compact?: 'compact' | 'medium'
    /** 菜单"回复" */
    onReply?: (message: DialogMessage) => void
    /** 菜单"编辑" */
    onEdit?: (message: DialogMessage) => void
    /** 撤回占位"重新编辑" */
    onReEdit?: (message: DialogMessage) => void
    /** 右键 / 长按头像 @ 对方 */
    onMention?: (userid: number) => void
    /** 机器人快捷指令填进输入框 */
    onFill?: (text: string, mode: FillMode) => void
}>()

const type = defineModel<MessageType>('type', {default: ''})

const emit = defineEmits<{
    /** 打开某条消息的回复列表 */
    replies: [message: DialogMessage]
}>()

const MAX_SELECT = 100
const SHAKE_DURATION = 800
const READ_THROTTLE = 100

const dialogs = useDialogStore()
const user = useUserStore()
const messages = useMessageStore()
const dialog = computed(() => dialogs.find(dialogId))
const list = useMessageList(() => dialogId, () => msgId, type, () => dialog.value?.session_id ?? 0)
const scroller = useTemplateRef<ReverseListExpose>('scroller')
const root = useTemplateRef<HTMLElement>('root')
const menu = useTemplateRef<InstanceType<typeof MessageMenu>>('menu')
const menuId = ref(0)

/** 打开时的第一条未读（之后读了也不变，分隔线留在原处） */
const unreadOne = ref(0)
const shakeId = ref(0)
/** 消息左右留白：竖屏 14（同旧版），横屏 32（独立窗口 / 回复抽屉 16，会话浮窗 12），嵌在任务详情右侧时右边 10（弹窗本身已有边距）；回到底部按钮离右边：竖屏同消息，横屏 30（独立窗口 / 回复抽屉 16，会话浮窗 12） */
const gutter = computed(() => windowState.portrait ? 'px-3.5' : flush ? 'px-8 pr-2.5' : compact === 'compact' ? 'px-3' : compact === 'medium' ? 'px-4' : 'px-8')
const selecting = ref(false)
const selected = ref(new Set<number>())
const emojiUsers = reactive({open: false, symbol: '', userids: [] as number[]})
const mergeOpen = ref(false)
const mergeMessage = shallowRef<DialogMessage | null>(null)
const forwardOpen = ref(false)
const forwardMessages = shallowRef<DialogMessage[]>([])
let shakeTimer: ReturnType<typeof setTimeout> | undefined
/** 重连后还没补拉：等滚到底部再拉 */
let staleAtBottom = false

const myTodoIds = computed(() => new Set(type.value === 'todo' ? messages.todos.filter(item => item.dialog_id === dialogId).map(item => item.msg_id) : []))

// —— 画面里的消息 ——
const visible = shallowRef(new Set<number>())
const elements = new Map<Element, number>()
const observer = new IntersectionObserver(entries => {
    const next = new Set(visible.value)
    for (const entry of entries) {
        const id = elements.get(entry.target)
        if (id !== undefined) {
            if (entry.isIntersecting) {
                next.add(id)
            } else {
                next.delete(id)
            }
        }
    }
    visible.value = next
})

function observe(id: number, el: unknown) {
    for (const [element, key] of elements) {
        if (key === id && element !== el) {
            observer.unobserve(element)
            elements.delete(element)
        }
    }
    if (el instanceof Element && !elements.has(el)) {
        elements.set(el, id)
        observer.observe(el)
    }
}

const lastVisible = computed(() => {
    const last = list.rows.value.at(-1)
    return !!last && visible.value.has(last.id)
})
const firstVisibleId = computed(() => list.rows.value.find(item => visible.value.has(item.id))?.id ?? 0)
const unreadAbove = computed(() => {
    const first = dialog.value?.unread_one ?? 0
    return first > 0 && firstVisibleId.value > 0 && first < firstVisibleId.value
})
/** AI 分段会话：会话的未读数和第一条未读含其他分段，改按当前分段已加载的消息算画面上方的未读 */
const sessionUnreadAbove = computed(() => dialog.value?.session_id
    ? list.rows.value.filter(item => item.id < firstVisibleId.value && !item.read_at && item.userid !== user.userId)
    : null)

const readVisible = useThrottleFn(() => {
    if (!windowActive.value || !list.prepared.value) {
        return
    }
    for (const item of list.rows.value) {
        if (visible.value.has(item.id) && item.type !== 'withdraw') {
            markRead(item)
        }
    }
}, READ_THROTTLE, true)

watch([visible, windowActive, list.prepared], () => {
    void readVisible()
    list.fillGaps(visible.value)
    if (staleAtBottom && lastVisible.value) {
        staleAtBottom = false
        void list.load()
    }
})

// —— 定位 ——
const locating = ref(false)
/** 右上角的定位提示；newCount 为反序列表记的底部新消息数（不算在"未读"里） */
function hintFor(newCount: number) {
    if (!dialog.value || msgId) {
        return null
    }
    const above = sessionUnreadAbove.value
    if (above) {
        return positionHint(dialog.value, above.length, above[0]?.id ?? 0)
    }
    return positionHint(dialog.value, (dialog.value.unread ?? 0) - newCount, unreadAbove.value ? dialog.value.unread_one ?? 0 : 0)
}

function shake(id: number) {
    scroller.value?.scrollToKey(id)
    shakeId.value = id
    clearTimeout(shakeTimer)
    shakeTimer = setTimeout(() => shakeId.value = 0, SHAKE_DURATION)
}

function locate(id: number): Promise<boolean> {
    return list.locate(id, shake)
}

async function locateHint(msgId: number) {
    if (locating.value) {
        return
    }
    locating.value = true
    try {
        await locate(msgId)
    } finally {
        locating.value = false
    }
}

async function toBottom(scrollToBottom: () => void) {
    if (list.hasNewer.value) {
        await list.load()
    }
    scrollToBottom()
}

// —— 表情回应 ——
function showEmojiUsers(message: DialogMessage, symbol: string) {
    const item = message.emoji?.find(emoji => emoji.symbol === symbol)
    if (item) {
        Object.assign(emojiUsers, {open: true, symbol, userids: item.userids})
    }
}

// —— 多选 ——
function toggleSelect(id: number) {
    const next = new Set(selected.value)
    if (next.has(id)) {
        next.delete(id)
    } else if (next.size < MAX_SELECT) {
        next.add(id)
    } else {
        toast.warning($L('最多选择(*)条消息', MAX_SELECT))
        return
    }
    selected.value = next
}

function startSelect(id?: number) {
    selecting.value = true
    selected.value = new Set(id ? [id] : [])
}

function cancelSelect() {
    selecting.value = false
    selected.value = new Set()
}

/** 转发：多选时按列表顺序 */
function forward(items: DialogMessage[]) {
    forwardMessages.value = items
    forwardOpen.value = true
}

function forwardSelected() {
    forward(list.rows.value.filter(item => selected.value.has(item.id)))
}

/** 菜单"完整对话"：回到全部消息再定位 */
async function locateInAll(id: number) {
    type.value = ''
    await nextTick()
    void locate(id)
}

provideMessageList({
    get dialog() {
        return dialog.value
    },
    get msgId() {
        return msgId
    },
    readonly: false,
    get messages() {
        return list.rows.value
    },
    get myTodoIds() {
        return myTodoIds.value
    },
    locate: id => void locate(id),
    openReplies: message => emit('replies', message),
    toggleEmoji,
    showEmojiUsers,
    openMergeForward: message => {
        mergeMessage.value = message
        mergeOpen.value = true
    },
    get menuId() {
        return menuId.value
    },
    openMenu: (message, bubble, point, target, atPoint) => menu.value?.open(message, bubble, point, target, atPoint),
    get reEdit() {
        return onReEdit
    },
    get mention() {
        return onMention
    },
    get fill() {
        return onFill
    },
})

// —— 切换会话、重连 ——
watch(() => dialogId, () => {
    unreadOne.value = dialog.value?.unread_one ?? 0
    cancelSelect()
}, {immediate: true})

watch(() => socketState.openCount, count => {
    if (count <= 1) {
        return
    }
    if (list.failed.value || lastVisible.value) {
        void list.load()
    } else {
        staleAtBottom = true
    }
})

onBeforeUnmount(() => {
    observer.disconnect()
    clearTimeout(shakeTimer)
})

/** 已有消息时又在拉（标题旁的加载圈） */
const loading = computed(() => list.loading.value > 0 && list.rows.value.length > 0)

/** 回到底部（发送后）；窗口不在最新处时先拉最新一页 */
function scrollToBottom(): Promise<void> {
    return toBottom(() => scroller.value?.scrollToBottom())
}

/**
 * AI 会话切换了分段（本端切换、新建，或当前分段被删后服务端换了一个）：重新拉最新一页并回到底部；
 * 先清掉本地这个会话的消息（旧分段的消息可能比新分段的还新，拉完按时间清不掉）
 */
watch(() => dialog.value?.session_id, async (next, prev) => {
    if (prev === undefined || next === undefined || msgId) {
        return
    }
    if (list.consumeLocatedSession(next)) {
        return
    }
    messages.forgetDialog(dialogId)
    await list.load()
    scroller.value?.scrollToBottom()
})

defineExpose({locate, startSelect, scrollToBottom, loading, selecting})
</script>

<template>
    <div ref="root" class="relative flex min-h-0 flex-col">
        <ReverseList
            ref="scroller"
            :items="list.rows.value"
            :item-key="item => item.id"
            :has-older="list.hasOlder.value"
            :has-newer="list.hasNewer.value"
            class="min-h-0 flex-1"
            @load-older="list.loadOlder"
            @load-newer="list.loadNewer"
        >
            <template #top>
                <div class="flex h-9 items-center justify-center pt-4" :class="gutter">
                    <span v-if="list.hasOlder.value || (list.loading.value > 0 && list.rows.value.length === 0)" class="block size-2 animate-pulse rounded-full bg-text-4" />
                </div>
            </template>
            <template #default="{item}">
                <div :ref="el => observe(item.id, el)" :class="[gutter, {'animate-shake': shakeId === item.id}]">
                    <MessageItem
                        :message="item"
                        :unread-start="item.id === unreadOne && !type && !msgId"
                        :selecting="selecting"
                        :selected="selected.has(item.id)"
                        @toggle-select="toggleSelect(item.id)"
                    />
                </div>
            </template>
            <template #bottom>
                <div v-if="list.hasNewer.value" class="flex h-9 items-center justify-center">
                    <span class="block size-2 animate-pulse rounded-full bg-text-4" />
                </div>
            </template>
            <template #overlay="{away, newCount: count, scrollToBottom: goBottom}">
                <div
                    v-if="list.prepared.value && list.loading.value === 0 && list.rows.value.length === 0 && !list.hasOlder.value"
                    class="pointer-events-none absolute inset-0 flex items-center justify-center text-[14px] text-text-3"
                >
                    {{ $L('暂无消息') }}
                </div>
                <button
                    v-for="hint in [hintFor(count)].filter(item => item !== null)"
                    :key="hint.msgId"
                    type="button"
                    class="absolute top-4 right-0 z-2 flex h-[34px] cursor-pointer items-center gap-1 rounded-l-full bg-primary pr-4 pl-3 text-[13px] text-on-accent shadow-sm"
                    @click="locateHint(hint.msgId)"
                >
                    <DooIcon :icon="locating ? LoaderCircle : ChevronsUp" :class="{'animate-spin-slow': locating}" class="text-[16px]" />
                    {{ hint.label }}
                </button>
                <button
                    v-if="away || count > 0"
                    type="button"
                    class="absolute bottom-3 z-2 flex size-10 cursor-pointer items-center justify-center rounded-full border border-separator bg-surface-raised text-[24px] text-text-2"
                    :class="windowState.portrait ? 'right-3.5' : flush ? 'right-1.5' : compact === 'compact' ? 'right-3' : compact === 'medium' ? 'right-4' : 'right-[30px]'"
                    :aria-label="$L('回到底部')"
                    @click="toBottom(goBottom)"
                >
                    <DooIcon :icon="ChevronDown" />
                    <DooBadge v-if="count > 0" :count="count" class="absolute -top-1.5 -right-1.5 mr-px" />
                </button>
            </template>
        </ReverseList>
        <!-- 和输入区同样的外边距、外框和单行高度，进出多选时消息列表不跳 -->
        <div v-if="selecting" class="shrink-0" :class="windowState.portrait ? 'bg-bg px-2.5 py-2' : flush ? 'pl-6' : compact === 'compact' ? 'px-3 pb-3' : compact === 'medium' ? 'px-4 pb-4' : 'px-6 pb-4'">
            <div class="flex h-11.5 items-center justify-between rounded-[10px] pr-2 pl-4" :class="windowState.portrait ? 'bg-surface' : 'bg-fill'">
                <div class="min-w-0 truncate text-[14px] text-text-2">
                    {{ $L('已选(*)条', selected.size) }}
                    <span v-if="selected.size >= MAX_SELECT" class="ml-1 text-[12px] text-danger">{{ $L('(最多(*)条)', MAX_SELECT) }}</span>
                </div>
                <div class="flex shrink-0 gap-2">
                    <DooButton type="primary" size="small" :disabled="selected.size === 0" @click="forwardSelected">{{ $L('转发') }}</DooButton>
                    <DooButton size="small" @click="cancelSelect">{{ $L('取消') }}</DooButton>
                </div>
            </div>
        </div>
        <MessageMenu
            ref="menu"
            v-model:message-id="menuId"
            :bounds="root"
            :replyable="!!onReply"
            :editable="!!onEdit"
            :full-context="type !== ''"
            @reply="message => onReply?.(message)"
            @edit="message => onEdit?.(message)"
            @forward="message => forward([message])"
            @select="message => startSelect(message.id)"
            @locate="locateInAll"
        />
        <EmojiUsers v-model:open="emojiUsers.open" :symbol="emojiUsers.symbol" :userids="emojiUsers.userids" />
        <MergeForwardDrawer v-model:open="mergeOpen" :message="mergeMessage" />
        <Forwarder v-model:open="forwardOpen" :messages="forwardMessages" @done="cancelSelect" />
    </div>
</template>
