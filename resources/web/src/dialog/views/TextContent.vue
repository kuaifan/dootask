<script setup lang="ts">
/**
 * 文本消息：富文本 HTML（见 text-format.ts、content.css）
 * - 纯表情（1–3 个 emoji）放大显示，表情包按图片显示
 * - 机器人的 AI 回复按片段时间线显示（AiRunContent.vue，判定见 ai-run.ts）
 * - Markdown 消息用 MarkdownView 显示；AI 回复里的结果卡片按原位穿插在正文里
 * - AI 占位正文"..."超过 10 分钟还没出字，显示"此消息已经过期"
 * - 有译文时接在正文下方（MessageTranslation.vue）
 * - 点击图片、@任务、待办清单等见 content-click.ts；图片加载失败换占位图（见 image-failed.ts）
 */
import {computed, provide} from 'vue'
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import AiCard from '@/ai/cards/AiCard.vue'
import {cardRaisedKey} from '@/ai/cards/types'
import {useUserStore} from '@/user/store'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {dayjs} from '@/utils/dayjs'
import {isAiRendered, markdownSegments, messageAi} from '../ai-run'
import {useContentClick} from '../content-click'
import {onImageError} from '../image-failed'
import {normalizeCopiedText} from '../message-actions'
import {emojiSize} from '../message-rows'
import {formatTextMessage} from '../text-format'
import type {DialogMessage} from '../types'
import AiRunContent from './AiRunContent.vue'
import MessageTranslation from './MessageTranslation.vue'
import './content.css'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()

const OVERDUE_MINUTES = 10
const EMOJI_CLASS = {1: 'text-[72px] leading-none', 2: 'text-[52px] leading-none tracking-[4px]', 3: 'text-[32px] leading-none tracking-[4px]'} as const

const user = useUserStore()
// 气泡是灰底，里面的 AI 卡片（含机器人 AI 回复里的）用白底
provide(cardRaisedKey, true)
const text = computed(() => typeof message.msg?.text === 'string' ? message.msg.text : '')
const overdue = computed(() => text.value === '...' && dayjs(message.created_at).isBefore(serverNow().subtract(OVERDUE_MINUTES, 'minute')))
const markdown = computed(() => message.msg?.type === 'md')
const ai = computed(() => messageAi(message))
const aiRendered = computed(() => isAiRendered(message))
const segments = computed(() => markdown.value ? markdownSegments(text.value, ai.value?.parts) : [])
const cardContext = computed(() => ({dialogMsgId: message.id, canAct: !!ai.value?.initiator && ai.value.initiator === user.userId}))
const html = computed(() => markdown.value ? '' : formatTextMessage(text.value, user.userId))
const onClick = useContentClick(() => message)
const emoji = computed(() => {
    const size = emojiSize(message)
    return size === 1 || size === 2 || size === 3 ? EMOJI_CLASS[size] : ''
})

function onCopy(event: ClipboardEvent) {
    const selection = document.getSelection()
    if (!selection || selection.isCollapsed || !event.clipboardData) {
        return
    }
    const raw = selection.toString()
    if (!raw) {
        return
    }
    // 富文本气泡里的 <p> / <ol data-list> 以 HTML 粘贴到外部应用会产生多余空行与错误列表间距，改写为清洗后的纯文本
    event.clipboardData.setData('text/plain', normalizeCopiedText(raw, false))
    event.preventDefault()
}
</script>

<template>
    <div>
        <AiRunContent v-if="ai && aiRendered" :message-id="message.id" :ai="ai" :self="self" :created-at="message.created_at" @click="onClick" />
        <div v-else-if="overdue" class="text-[14px] leading-5 text-text-3">{{ $L('此消息已经过期') }}</div>
        <div v-else-if="markdown" data-message-text @click="onClick" @error.capture="onImageError">
            <template v-for="(segment, index) in segments" :key="index">
                <AiCard v-if="segment.type === 'card'" :part="segment.part" :context="cardContext" class="my-1 max-w-105 min-w-[min(--spacing(55),100%)]" />
                <MarkdownView v-else :text="segment.text" :class="{'is-self': self}" />
            </template>
        </div>
        <!-- eslint-disable-next-line vue/no-v-html -- 服务端存的富文本 -->
        <div v-else data-message-text class="message-text p-0.5" :class="[emoji, {'is-self': self}]" @click="onClick" @copy="onCopy" @error.capture="onImageError" v-html="html" />
        <MessageTranslation :message="message" :self="self" :markdown="markdown" />
    </div>
</template>
