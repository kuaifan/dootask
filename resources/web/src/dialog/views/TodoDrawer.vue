<script setup lang="ts">
/**
 * 待办详情抽屉（会话里点"我有 N 条未完成"的某一条）
 * - 显示要办的那条消息（本地没有时拉 dialog/msg/one），只读
 * - "回到原文"定位到原消息后关闭；"完成"提交 dialog/msg/done 后关闭
 */
import {computed, ref, shallowRef, watch} from 'vue'
import {LogOut, SquareCheck} from 'lucide-vue-next'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {useMessageStore, type DialogTodo} from '../messages'
import {doneTodo} from '../todo'
import type {DialogMessage} from '../types'
import {provideReadonlyMessageList} from './context'
import MessageItem from './MessageItem.vue'

const {todo, locate} = defineProps<{
    todo: DialogTodo | null
    locate: (msgId: number) => Promise<boolean>
}>()

const open = defineModel<boolean>('open', {default: false})

const messages = useMessageStore()
const fetched = shallowRef<DialogMessage | null>(null)
const locating = ref(false)
const doing = ref(false)

const message = computed(() => {
    const id = todo?.msg_id ?? 0
    return messages.find(id) ?? (fetched.value?.id === id ? fetched.value : null)
})

watch(() => open.value && todo?.msg_id, async id => {
    if (!id || messages.find(id)) {
        return
    }
    try {
        const {data} = await get<DialogMessage>('dialog/msg/one', {msg_id: id})
        fetched.value = data
    } catch (error) {
        alertApiError(error)
    }
}, {immediate: true})

async function backToOriginal() {
    if (!todo || locating.value) {
        return
    }
    locating.value = true
    try {
        if (await locate(todo.msg_id)) {
            open.value = false
        }
    } finally {
        locating.value = false
    }
}

async function done() {
    if (!todo || doing.value) {
        return
    }
    doing.value = true
    try {
        await doneTodo(todo.dialog_id, todo.id)
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        doing.value = false
    }
}

provideReadonlyMessageList(() => message.value ? [message.value] : [])
</script>

<template>
    <DooDrawer v-model:open="open" :size="500">
        <template #title>{{ $L('待办消息') }}</template>
        <div class="flex min-h-full flex-col">
            <div class="relative flex-1 px-8 py-4">
                <template v-if="message">
                    <MessageItem :message="message" />
                    <div class="mt-2 flex justify-center">
                        <DooButton type="text" :icon="LogOut" :loading="locating" @click="backToOriginal">{{ $L('回到原文') }}</DooButton>
                    </div>
                </template>
                <DooSpin v-else fix size="large" />
            </div>
            <div class="sticky bottom-0 bg-surface px-8 pt-3 pb-6">
                <DooButton type="primary" size="large" :icon="SquareCheck" :loading="doing" block @click="done">{{ $L('完成') }}</DooButton>
            </div>
        </div>
    </DooDrawer>
</template>
