<script setup lang="ts">
/**
 * 系统消息：居中一行灰字
 * - 标注 / 置顶："某人 标注了 '摘要'"；待办：设待办（给哪些人，超过 3 人显示 +N）/ 取消待办 / 完成（完成人，超过 3 人显示 +N）
 *   点击定位到原消息
 * - 通知：服务端接口发的（source=api）原样显示，否则翻译
 * - 撤回：自己撤回、5 分钟内还能重新编辑的占位；有输入框的列表显示"重新编辑"，点击把原文放回输入框
 */
import {computed} from 'vue'
import {$L} from '@/i18n'
import UserName from '@/user/UserName.vue'
import {messageDesc, type MessageData} from '../message-desc'
import type {DialogMessage} from '../types'
import {noticeText} from '../preset-text'
import {useMessageListContext} from './context'

const {message} = defineProps<{
    message: DialogMessage
}>()

const context = useMessageListContext()

const MAX_USERS = 3

const msg = computed(() => message.msg ?? {})
const data = computed(() => (msg.value.data ?? {}) as MessageData & {id?: number, userids?: string, done_userids?: number[]})
const desc = computed(() => messageDesc(data.value))

const action = computed(() => {
    const remove = msg.value.action === 'remove'
    switch (message.type) {
        case 'tag':
            return remove ? $L('取消标注') : $L('标注了')
        case 'top':
            return remove ? $L('取消置顶') : $L('置顶了')
        default:
            return remove ? $L('取消待办') : msg.value.action === 'done' ? $L('完成') : $L('设待办')
    }
})

/** 完成待办的人（倒序，第一个是最后完成的） */
const doneUsers = computed(() => msg.value.action === 'done' ? data.value.done_userids ?? [] : [])
/** 设待办时指定的人 */
const todoUsers = computed(() => msg.value.action === 'add' && data.value.userids ? data.value.userids.split(',').map(Number) : [])

const notice = computed(() => noticeText(msg.value))

function locate() {
    if (data.value.id) {
        context.locate(data.value.id)
    }
}
</script>

<template>
    <div class="mx-auto w-fit max-w-[80%] rounded-lg bg-fill-pressed px-2 py-1 text-[12px] break-words text-text-3" :class="{'cursor-pointer': message.type !== 'notice' && message.type !== 'withdraw'}" @click="locate">
        <template v-if="message.type === 'notice'">{{ notice }}</template>
        <template v-else-if="message.type === 'withdraw'">
            {{ $L('你撤回了一条消息') }}<em v-if="context.reEdit && msg.text" class="ml-1 cursor-pointer text-primary not-italic" @click="context.reEdit(message)">{{ $L('重新编辑') }}</em>
        </template>
        <template v-else>
            <template v-if="doneUsers.length > 0">
                <template v-for="(userid, index) in doneUsers.slice(0, MAX_USERS)" :key="userid">
                    <template v-if="index > 0">、</template><UserName :userid="userid" />
                </template>
                <template v-if="doneUsers.length > MAX_USERS">、+{{ doneUsers.length - MAX_USERS }}</template>
            </template>
            <UserName v-else :userid="message.userid" />
            {{ action }}
            "{{ desc }}"
            <template v-if="todoUsers.length > 0">
                <span class="pr-1">{{ $L('[todo_target].给') }}</span>
                <template v-for="(userid, index) in todoUsers.slice(0, MAX_USERS)" :key="userid">
                    <template v-if="index > 0">、</template><UserName :userid="userid" />
                </template>
                <template v-if="todoUsers.length > MAX_USERS">、+{{ todoUsers.length - MAX_USERS }}</template>
            </template>
        </template>
    </div>
</template>
