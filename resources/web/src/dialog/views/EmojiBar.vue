<script setup lang="ts">
/**
 * 表情回应条：每个表情显示符号和回应人（自己排第一，按窗口宽度最多显示 2–6 人，超出显示"+N位"）
 * - 点符号切换自己的回应，点人名打开回应详情
 */
import {computed} from 'vue'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {useUserStore} from '@/user/store'
import UserName from '@/user/UserName.vue'
import type {DialogMessage} from '../types'
import {useMessageListContext} from './context'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()

const context = useMessageListContext()
const user = useUserStore()

const limit = computed(() => Math.min(6, Math.max(2, Math.floor((windowState.width - 180) / 52))))

const items = computed(() => (message.emoji ?? []).map(({symbol, userids}) => {
    const mine = userids.includes(user.userId)
    const sorted = mine ? [user.userId, ...userids.filter(id => id !== user.userId)] : userids
    return {symbol, mine, users: sorted.slice(0, limit.value), more: Math.max(0, sorted.length - limit.value)}
}))
</script>

<template>
    <ul class="flex flex-wrap items-center">
        <li
            v-for="item in items"
            :key="item.symbol"
            class="mt-1.5 mr-2 flex cursor-pointer items-start rounded-[14px] px-2 py-0.5 leading-[22px]"
            :class="self ? (item.mine ? 'bg-primary-pressed' : 'bg-primary-pressed/50') : (item.mine ? 'bg-fill-pressed' : 'bg-fill')"
        >
            <button type="button" class="cursor-pointer text-[16px] transition-transform duration-300 hover:scale-150" @click.stop="context.toggleEmoji(message, item.symbol)">{{ item.symbol }}</button>
            <button type="button" class="flex cursor-pointer flex-wrap items-center pl-1.5 text-[12px]" :class="self ? 'text-on-accent' : 'text-text-3'" @click.stop="context.showEmojiUsers(message, item.symbol)">
                <template v-for="(userid, index) in item.users" :key="userid">
                    <template v-if="index > 0">、</template><UserName :userid="userid" />
                </template>
                <template v-if="item.more > 0">、{{ $L('+(*)位', item.more) }}</template>
            </button>
        </li>
    </ul>
</template>
