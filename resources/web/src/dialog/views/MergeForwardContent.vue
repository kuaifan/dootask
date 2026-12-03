<script setup lang="ts">
/**
 * 合并转发消息：标题（某某的聊天记录）、前几条的摘要、"共 N 条消息"，点击打开详情
 */
import {computed} from 'vue'
import {$L} from '@/i18n'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {mergeForwardTitle, messageDesc, type MessageData} from '../message-desc'
import type {DialogMessage} from '../types'
import {useMessageListContext} from './context'

const {message} = defineProps<{
    message: DialogMessage
}>()

const context = useMessageListContext()
const msg = computed(() => message.msg ?? {})
const preview = computed(() => Array.isArray(msg.value.preview) ? msg.value.preview as (MessageData & {userid: number})[] : [])
</script>

<template>
    <div class="max-w-[300px] min-w-[200px] cursor-pointer rounded-[8px] bg-surface-2 p-3 transition-colors hover:bg-[color-mix(in_srgb,var(--color-surface-2),var(--color-text)_5%)]" @click="context.openMergeForward(message)">
        <div class="mb-2 text-[13px] font-medium text-text">{{ mergeForwardTitle(msg) }}</div>
        <div v-for="(item, index) in preview" :key="index" class="flex items-center text-[12px] leading-[22px] whitespace-nowrap text-text-2">
            <UserAvatar :userid="item.userid" :size="14" class="mr-1" />
            <UserName :userid="item.userid" class="shrink-0" />
            <span class="mx-0.5">:</span>
            <span class="min-w-0 flex-1 truncate">{{ messageDesc(item) }}</span>
        </div>
        <div class="mt-2 border-t border-separator pt-2 text-[12px] text-text-3">{{ $L('共(*)条消息', Number(msg.count) || 0) }}</div>
    </div>
</template>
