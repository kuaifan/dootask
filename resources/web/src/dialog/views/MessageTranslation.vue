<script setup lang="ts">
/**
 * 消息译文：分隔线中间是译文语言，下方为译文（md 消息按 Markdown 显示）
 * - 点语言打开菜单：切换目标语言（切换后翻译成新语言）、重新翻译、隐藏翻译
 */
import {computed} from 'vue'
import {$L, isLanguageName, languageList} from '@/i18n'
import type {DropdownEntry, DropdownOption} from '@/ui/dropdown'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {useUserStore} from '@/user/store'
import {formatTextMessage} from '../text-format'
import {useTranslationStore} from '../translation'
import type {DialogMessage} from '../types'

const {message, self, markdown = false, plain = false} = defineProps<{
    message: DialogMessage
    self: boolean
    /** 译文按 Markdown 显示 */
    markdown?: boolean
    /** 译文按纯文字显示（语音转写） */
    plain?: boolean
}>()

const translation = useTranslationStore()
const user = useUserStore()
const item = computed(() => translation.find(message.id))

const menu = computed<DropdownEntry[]>(() => [
    ...Object.entries(languageList).map(([command, label]) => ({label, command, checked: command === translation.language})),
    {label: $L('重新翻译'), command: 'retranslate', divided: true},
    {label: $L('隐藏翻译'), command: 'hide'},
])

function onCommand(command: DropdownOption['command']) {
    if (command === 'retranslate') {
        void translation.translate(message.id, true)
    } else if (command === 'hide') {
        translation.hide(message.id)
    } else if (isLanguageName(command) && command !== translation.language) {
        translation.setLanguage(command)
        void translation.translate(message.id)
    }
}
</script>

<template>
    <template v-if="item">
        <div class="my-1.5 flex w-full items-center justify-center">
            <span class="h-px min-w-[18px] flex-1 scale-y-50" :class="self ? 'bg-on-accent/20' : 'bg-separator'" />
            <DooDropdown :items="menu" placement="bottom" @command="onCommand">
                <span class="cursor-pointer px-2 text-[12px] opacity-60 hover:opacity-80">{{ item.label }}</span>
            </DooDropdown>
            <span class="h-px min-w-[18px] flex-1 scale-y-50" :class="self ? 'bg-on-accent/20' : 'bg-separator'" />
        </div>
        <MarkdownView v-if="markdown" :text="item.content" :class="{'is-self': self}" />
        <div v-else-if="plain" class="text-[14px] leading-5 break-words whitespace-pre-wrap">{{ item.content }}</div>
        <!-- eslint-disable-next-line vue/no-v-html -- 译文按消息富文本格式化 -->
        <div v-else class="message-text p-0.5" :class="{'is-self': self}" v-html="formatTextMessage(item.content, user.userId)" />
    </template>
</template>
