<script setup lang="ts">
/**
 * 竖屏（窄屏任务页、独立窗口竖着拉窄）「讨论」页签：任务讨论最新的几条消息（只读，不含系统消息），底部「查看全部讨论」/「在聊天中继续讨论」进会话页
 * - 消息取自本地消息库（推送实时更新），显示时向服务端拉一次最新的
 * - 还没有讨论时显示「暂无讨论」，不创建讨论
 */
import {computed, ref, watch} from 'vue'
import {LoaderCircle} from 'lucide-vue-next'
import {post} from '@/api/client'
import {useMessageStore} from '@/dialog/messages'
import {isSystemMessage} from '@/dialog/message-rows'
import type {DialogMessage} from '@/dialog/types'
import {provideReadonlyMessageList} from '@/dialog/views/context'
import MessageItem from '@/dialog/views/MessageItem.vue'
import {$L} from '@/i18n'
import type {Task} from '../types'
import {useOpenDiscussion} from './discussion'

/** 显示的条数 */
const SIZE = 3
/** 多取一些，去掉系统消息后还够显示 */
const TAKE = 20

const {task} = defineProps<{
    task: Task
}>()

const messageStore = useMessageStore()
const {opening, open} = useOpenDiscussion(() => task)
const loading = ref(false)

const list = computed(() => {
    const dialogId = task.dialog_id
    if (!dialogId) {
        return []
    }
    return messageStore.messages
        .filter(item => item.dialog_id === dialogId && item.created_at && !isSystemMessage(item))
        .sort((a, b) => b.id - a.id)
        .slice(0, SIZE)
        .reverse()
})

watch(() => task.dialog_id, async dialogId => {
    if (!dialogId) {
        return
    }
    loading.value = true
    try {
        const {data} = await post<{data?: DialogMessage[]}>('dialog/msg/latest', {dialogs: [{id: dialogId, latest_id: 0}], take: TAKE})
        messageStore.save(data.data ?? [])
    } catch (error) {
        console.warn(error)
    } finally {
        loading.value = false
    }
}, {immediate: true})

provideReadonlyMessageList(() => list.value)
</script>

<template>
    <div class="ml-[5px] pt-2">
        <div v-if="list.length === 0" class="flex min-h-24 items-center justify-center text-[14px] text-text-3">
            <DooIcon v-if="loading" :icon="LoaderCircle" class="animate-spin text-[18px]" />
            <template v-else>{{ $L('暂无讨论') }}</template>
        </div>
        <template v-else>
            <MessageItem v-for="item in list" :key="item.id" :message="item" />
            <div class="flex h-12 cursor-pointer items-center justify-center gap-1 text-[14px] text-primary-text" @click="open">
                <DooIcon v-if="opening" :icon="LoaderCircle" class="animate-spin" />
                {{ (task.msg_num ?? 0) > list.length ? $L('查看全部讨论') : $L('在聊天中继续讨论') }}
            </div>
        </template>
    </div>
</template>
