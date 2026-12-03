<script setup lang="ts">
/**
 * 合并转发详情：右侧抽屉里的只读消息列表（dialog/msg/mergedetail），加载失败时关闭
 * - 详情里还有合并转发时再叠一层抽屉
 * - 只读：表情回应、回复列表、定位都不响应
 */
import {computed, ref, shallowRef, watch} from 'vue'
import {get} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {mergeForwardTitle} from '../message-desc'
import type {DialogMessage} from '../types'
import {provideReadonlyMessageList} from './context'
import MessageItem from './MessageItem.vue'

const {message} = defineProps<{
    message: DialogMessage | null
}>()

const open = defineModel<boolean>('open', {default: false})

const loading = ref(false)
const messages = shallowRef<DialogMessage[]>([])
const nested = ref(false)
const nestedMessage = shallowRef<DialogMessage | null>(null)
const title = computed(() => message ? mergeForwardTitle(message.msg ?? {}) : '')

async function load(id: number) {
    loading.value = true
    messages.value = []
    try {
        const {data} = await get<{msgs?: DialogMessage[]}>('dialog/msg/mergedetail', {msg_id: id})
        if (message?.id === id) {
            messages.value = data.msgs ?? []
        }
    } catch (error) {
        toastApiError(error)
        open.value = false
    } finally {
        loading.value = false
    }
}

watch(() => open.value && message?.id, id => {
    if (id) {
        void load(id)
    }
}, {immediate: true})

provideReadonlyMessageList(() => messages.value, item => {
    nestedMessage.value = item
    nested.value = true
})
</script>

<template>
    <DooDrawer v-model:open="open" :size="500">
        <template #title>{{ title }}</template>
        <div class="relative min-h-full">
            <DooSpin v-if="loading" fix size="large" />
            <div class="px-8 py-4">
                <MessageItem v-for="item in messages" :key="item.id" :message="item" />
            </div>
        </div>
        <MergeForwardDrawer v-model:open="nested" :message="nestedMessage" />
    </DooDrawer>
</template>
