<script setup lang="ts">
/**
 * 一条消息：系统消息居中显示，其余为头像 + 气泡（自己的靠右）
 * - 群聊、合并转发详情显示发送者昵称（AI 助手显示消息里带的昵称）
 * - 气泡：回复引用（点击定位到原消息）、转发来源（转发时选了隐藏的不显示）、正文、表情回应
 * - 纯表情消息（一个表情包或 1–3 个 emoji）去掉气泡背景并放大
 * - 带红点（dot）的消息点击后消除红点
 * - 多选时可选的消息左侧显示勾选框
 * - 气泡右键（鼠标，菜单弹在右键位置）/ 长按（触屏，菜单摆在气泡上下）打开消息菜单，菜单开着时气泡加阴影；多选时长按改为勾选
 * - 头像右键 / 长按 @ 对方（列表有输入框时，AI 助手除外）
 * - 安卓键盘弹出时按下消息，短时间内关掉系统长按选字（否则输入框失焦，页面跟着抖）
 */
import {computed, useTemplateRef} from 'vue'
import {Circle, CircleCheck} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {suppressLongPressSelect} from '@/platform/app'
import {keyboard} from '@/platform/keyboard'
import {createLongPress} from '@/ui/long-press'
import {useUserStore} from '@/user/store'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {emojiSize, isSelectable, isSystemMessage} from '../message-rows'
import {openDialogUser} from '../open'
import {clearDot} from '../read'
import type {DialogMessage} from '../types'
import {useMessageListContext} from './context'
import EmojiBar from './EmojiBar.vue'
import MessageContent from './MessageContent.vue'
import MessageFoot from './MessageFoot.vue'
import ReplyQuote from './ReplyQuote.vue'
import SystemMessage from './SystemMessage.vue'

const {message, unreadStart = false, selecting = false, selected = false} = defineProps<{
    message: DialogMessage
    /** 第一条未读：上方显示"以下为新消息" */
    unreadStart?: boolean
    selecting?: boolean
    selected?: boolean
}>()

const emit = defineEmits<{
    toggleSelect: []
}>()

const context = useMessageListContext()
const user = useUserStore()

/**
 * 按行宽限宽的消息（同旧版）：宽屏文本、长文本、语音、接龙最多 70%；
 * 窄屏文本、文件、位置、模板最多行宽减 80px，长文本、语音、接龙仍 70%；其余（图片等）按自身宽度
 */
const WIDTH_LIMITS: Record<string, string> = {
    'text': 'max-w-[70%] narrow:max-w-[calc(100%-80px)]',
    'longtext': 'max-w-[70%]',
    'record': 'max-w-[70%]',
    'word-chain': 'max-w-[70%]',
    'file': 'narrow:max-w-[calc(100%-80px)]',
    'location': 'narrow:max-w-[calc(100%-80px)]',
    'template': 'narrow:max-w-[calc(100%-80px)]',
}

const self = computed(() => message.userid === user.userId)
const system = computed(() => isSystemMessage(message))
const emoji = computed(() => emojiSize(message))
const msg = computed(() => message.msg ?? {})
const nickname = computed(() => message.userid === -1 && typeof msg.value.nickname === 'string' ? msg.value.nickname : '')

/** 回复列表里，被回复的那条不再显示引用、回复数 */
const inReplies = computed(() => context.msgId > 0)
const replyData = computed(() => {
    const data = msg.value.reply_data as DialogMessage | undefined
    return !inReplies.value && message.reply_id && data?.userid ? data : undefined
})
const forwardUser = computed(() => {
    const data = msg.value.forward_data as {show?: number, userid?: number} | undefined
    return !inReplies.value && message.forward_id && data?.show && data.userid ? data.userid : 0
})

function onHeadClick() {
    void clearDot(message)
}

const bubble = useTemplateRef<HTMLElement>('bubble')
const menuEnabled = computed(() => !context.readonly && !selecting)

function openMenu(point: {x: number, y: number}, target: Element, atPoint: boolean) {
    if (bubble.value) {
        context.openMenu(message, bubble.value, point, target, atPoint)
    }
}

const LONG_PRESS_SELECT_OFF = 500

let pointerType = ''

function onPointerDown(event: PointerEvent) {
    pointerType = event.pointerType
    if (event.pointerType === 'touch' && keyboard.show) {
        suppressLongPressSelect(LONG_PRESS_SELECT_OFF)
    }
    press.down(event)
}

function onContextMenu(event: MouseEvent) {
    if (!menuEnabled.value || !(event.target instanceof Element)) {
        return
    }
    event.preventDefault()
    // 触屏的长按交给 press 计时（iOS 不发 contextmenu，安卓发的这次忽略）
    if (pointerType !== 'touch') {
        openMenu({x: event.clientX, y: event.clientY}, event.target, true)
    }
}

// 长按位置下的元素才是按到的图片、链接（currentTarget 是气泡本身）
// 头像：群聊左键点击发起私聊（自己与 AI 助手除外）；右键 / 长按 @ 对方（AI 助手除外）
const chatable = computed(() => context.dialog?.type === 'group' && !selecting && message.userid > 0 && !self.value)
const mentionable = computed(() => !!context.mention && !selecting && message.userid !== -1)
const avatarPress = createLongPress(() => context.mention?.(message.userid))
let openingChat = false

async function onAvatarClick() {
    if (!chatable.value || openingChat) {
        return
    }
    openingChat = true
    try {
        await openDialogUser(message.userid)
    } catch (error) {
        alertApiError(error)
    } finally {
        openingChat = false
    }
}

function onAvatarPointerDown(event: PointerEvent) {
    pointerType = event.pointerType
    if (mentionable.value) {
        avatarPress.down(event)
    }
}

function onAvatarContextMenu(event: MouseEvent) {
    if (!mentionable.value) {
        return
    }
    event.preventDefault()
    if (pointerType !== 'touch') {
        context.mention?.(message.userid)
    }
}

const press = createLongPress(point => {
    if (selecting) {
        if (isSelectable(message)) {
            emit('toggleSelect')
        }
    } else if (menuEnabled.value) {
        openMenu(point, document.elementFromPoint(point.x, point.y) ?? bubble.value!, false)
    }
})
</script>

<template>
    <div class="relative pb-4" :class="{'pt-11': unreadStart}">
        <div v-if="unreadStart" class="absolute inset-x-0 top-1 flex items-center justify-center">
            <em class="mx-3 h-px max-w-20 flex-1 bg-fill-pressed" />
            <span class="text-[12px] text-text-3">{{ $L('以下为新消息') }}</span>
            <em class="mx-3 h-px max-w-20 flex-1 bg-fill-pressed" />
        </div>
        <SystemMessage v-if="system" :message="message" />
        <div v-else class="flex items-start" :class="{'flex-row-reverse': self, 'cursor-pointer': selecting}" @click="selecting && isSelectable(message) && emit('toggleSelect')">
            <button
                v-if="selecting && isSelectable(message)"
                type="button"
                class="mt-px mr-1 flex size-7 shrink-0 items-center justify-center text-[22px] transition-colors"
                :class="selected ? 'text-primary' : 'text-text-4'"
                :aria-label="selected ? $L('取消选择') : $L('选择')"
            >
                <DooIcon :icon="selected ? CircleCheck : Circle" :solid="selected" />
            </button>
            <UserAvatar
                :userid="message.userid"
                :size="30"
                class="mb-5 touch:[-webkit-touch-callout:none]"
                :class="{'cursor-pointer': chatable}"
                @click.stop="onAvatarClick"
                @pointerdown="onAvatarPointerDown"
                @pointermove="avatarPress.cancel"
                @pointerup="avatarPress.cancel"
                @pointercancel="avatarPress.cancel"
                @contextmenu="onAvatarContextMenu"
            />
            <div class="relative flex min-w-0 flex-1 flex-col" :class="[self ? 'mr-2 items-end' : 'ml-2 items-start', WIDTH_LIMITS[message.type ?? '']]">
                <div v-if="context.readonly || context.dialog?.type === 'group'" class="mb-1.5 h-[22px] max-w-full truncate text-[13px] leading-[22px] text-text-2 opacity-80">
                    <UserName :userid="message.userid" :name="nickname" />
                </div>
                <div
                    ref="bubble"
                    class="relative flex max-w-full min-w-8 flex-col p-2 transition-shadow duration-300 touch:[-webkit-touch-callout:none]"
                    :class="[
                        {'shadow-md': context.menuId === message.id},
                        // 多选时点气泡只切换选中，里面的图片、文件、链接不响应
                        selecting && '*:pointer-events-none',
                        self ? 'rounded-[8px_2px_8px_8px]' : 'rounded-[2px_8px_8px_8px]',
                        // 正文颜色由气泡定，不继承外层（任务详情的讨论区外层是次要文字色）
                        emoji ? 'bg-transparent' : self ? 'bg-bubble-self text-on-accent' : 'bg-fill text-text',
                        message.dot && ['after:absolute after:top-1/2 after:size-2 after:-translate-y-1/2 after:rounded-full after:bg-danger', self ? 'after:-left-4' : 'after:-right-4'],
                    ]"
                    @click="onHeadClick"
                    @contextmenu="onContextMenu"
                    @pointerdown="onPointerDown"
                    @pointermove="press.cancel"
                    @pointerup="press.cancel"
                    @pointercancel="press.cancel"
                >
                    <ReplyQuote v-if="replyData" :data="replyData" :self="self" @click.stop="context.locate(message.reply_id!)" />
                    <div v-if="forwardUser" class="relative mb-1 h-5 pl-[9px] text-[13px] leading-5 font-medium before:absolute before:inset-y-0 before:left-0 before:w-[2.4px] before:rounded-sm" :class="self ? 'before:bg-on-accent' : 'text-primary before:bg-primary/70'">
                        <UserName :userid="forwardUser" />
                    </div>
                    <MessageContent :message="message" :self="self" class="any-pointer-fine:select-text" />
                    <EmojiBar v-if="message.emoji?.length" :message="message" :self="self" />
                </div>
                <MessageFoot :message="message" :self="self" />
            </div>
        </div>
    </div>
</template>
