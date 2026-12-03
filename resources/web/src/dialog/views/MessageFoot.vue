<script setup lang="ts">
/**
 * 气泡底部：回复数、标注、待办、已编辑、发送状态、时间、已读状态
 * - "N 条回复"点击打开回复列表；标注图标点击提示标注人
 * - 发送失败的图标点击可重新发送或取消发送
 * - 时间默认相对时间，点击切换完整时间
 * - 已读（只在自己发的消息上显示；自己的会话、回复列表里不显示）：
 *   群聊为已读百分比圆环，点开拉 dialog/msg/readlist 显示已读 / 未读两列；单聊为单勾 / 双勾
 */
import {computed, ref} from 'vue'
import {Check, CheckCheck, CircleAlert, LoaderCircle, MessageCircle, PencilLine, Tag} from 'lucide-vue-next'
import {get} from '@/api/client'
import {showSpinner, hideSpinner} from '@/app/status'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {formatDialogTime} from '../list'
import {isMessageLoading} from '../message-busy'
import {useSendingStore} from '../sending'
import type {DialogMessage} from '../types'
import {useMessageListContext} from './context'
import TodoPopover from './TodoPopover.vue'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()

interface ReadMember {
    userid: number
    read_at?: string | null
}

const context = useMessageListContext()
const user = useUserStore()
const basic = useUserBasicStore()
const sendingStore = useSendingStore()

const fullTime = ref(false)
const readOpen = ref(false)
const readLoading = ref(false)
const readMembers = ref<ReadMember[]>([])

/** 还没发出去（本地临时消息） */
/** 发送中，或正在处理（表情回应、转文字、翻译） */
const sending = computed(() => !message.created_at || isMessageLoading(message.id))
const inReplies = computed(() => context.msgId > 0)
const showRead = computed(() => {
    const dialog = context.dialog
    return self && !inReplies.value && !(dialog?.dialog_user && dialog.dialog_user.userid === user.userId)
})
const readList = computed(() => readMembers.value.filter(item => item.userid !== user.userId && item.read_at))
const unreadList = computed(() => readMembers.value.filter(item => item.userid !== user.userId && !item.read_at))

async function showTag() {
    showSpinner(600)
    try {
        const tagger = await basic.load(message.tag!)
        if (tagger?.nickname) {
            toast.info($L('标注人员：(*) (ID: (*))', tagger.nickname, tagger.userid))
        } else {
            toast.error($L('标注人员不存在'))
        }
    } finally {
        hideSpinner()
    }
}

async function toggleRead() {
    if (readLoading.value) {
        return
    }
    if (readOpen.value) {
        readOpen.value = false
        return
    }
    readLoading.value = true
    try {
        const {data} = await get<ReadMember[]>('dialog/msg/readlist', {msg_id: message.id})
        readMembers.value = Array.isArray(data) ? data : []
    } catch (error) {
        console.warn('[dialog]', error)
        readMembers.value = []
    } finally {
        readLoading.value = false
    }
    readOpen.value = true
}
</script>

<template>
    <div class="flex h-[21px] items-center pt-1 leading-none">
        <button v-if="!inReplies && message.reply_num" type="button" class="mr-1.5 flex cursor-pointer items-center text-[12px] text-primary" @click="context.openReplies(message)">
            <DooIcon :icon="MessageCircle" class="pr-0.5 text-[13px]" />
            {{ $L('(*)条回复', message.reply_num) }}
        </button>
        <button v-if="message.tag" type="button" class="mr-1.5 flex cursor-pointer items-center text-[13px]" :aria-label="$L('标注')" @click="showTag">
            <DooIcon :icon="Tag" />
        </button>
        <TodoPopover v-if="message.todo" :message="message" :self="self" :mine="context.myTodoIds.has(message.id)" />
        <span v-if="message.modify" class="mr-1.5 flex items-center text-[13px]">
            <DooIcon :icon="PencilLine" />
        </span>
        <button v-if="message.error === true" type="button" class="flex cursor-pointer" :aria-label="$L('发送失败')" @click="sendingStore.showFailure(message.id)">
            <DooIcon :icon="CircleAlert" solid class="text-[14px] text-danger" />
        </button>
        <DooIcon v-else-if="sending" :icon="LoaderCircle" class="mx-0.5 animate-spin-slow text-[10px] text-primary" />
        <template v-else>
            <button type="button" class="cursor-pointer text-[12px] text-text-4" :title="fullTime ? undefined : message.created_at" @click="fullTime = !fullTime">
                {{ fullTime ? message.created_at : formatDialogTime(message.created_at!) }}
            </button>
            <template v-if="showRead">
                <DooPopover v-if="context.dialog?.type === 'group'" v-model:open="readOpen" trigger="manual" :placement="self ? 'bottom-end' : 'bottom-start'">
                    <button type="button" class="ml-1 flex cursor-pointer items-center" :aria-label="$L('已读')" @click.stop="toggleRead">
                        <DooIcon v-if="readLoading" :icon="LoaderCircle" class="animate-spin-slow text-[14px] text-primary" />
                        <DooProgressCircle v-else :percent="message.percentage ?? 0" :size="14" :stroke-width="2">
                            <span />
                        </DooProgressCircle>
                    </button>
                    <template #content>
                        <div class="flex w-[360px] max-w-[72vw] p-3">
                            <DooScrollbar v-for="(list, index) in [readList, unreadList]" :key="index" class="max-h-[300px] min-w-0 flex-1" :class="{'border-l border-separator pl-3': index === 1}">
                                <div class="sticky top-0 z-10 flex items-center bg-surface-overlay pb-3 text-[14px] text-text">
                                    <em class="pr-1.5 text-[18px] font-semibold not-italic">{{ list.length }}</em>{{ index === 0 ? $L('已读') : $L('未读') }}
                                </div>
                                <ul>
                                    <li v-for="item in list" :key="item.userid" class="flex min-h-[26px] items-center gap-1.5 pb-3 text-[14px] text-text">
                                        <UserAvatar :userid="item.userid" :size="26" />
                                        <UserName :userid="item.userid" class="min-w-0 flex-1 truncate" />
                                    </li>
                                </ul>
                            </DooScrollbar>
                        </div>
                    </template>
                </DooPopover>
                <DooIcon v-else :icon="message.percentage === 100 ? CheckCheck : Check" class="ml-1 scale-90 text-[12px] text-primary" />
            </template>
        </template>
    </div>
</template>
