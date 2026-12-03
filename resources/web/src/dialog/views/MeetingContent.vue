<script setup lang="ts">
/**
 * 会议消息：主题、创建人、频道 ID（三位一组），底部"点击加入会议"（已结束的整卡变淡、显示"会议已结束"）
 */
import {computed} from 'vue'
import {ChevronRight} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import type {DialogMessage} from '../types'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()

const msg = computed(() => message.msg ?? {})
const name = computed(() => String(msg.value.name ?? ''))
const meetingId = computed(() => String(msg.value.meetingid ?? ''))
const ended = computed(() => !!msg.value.end_at)

function join() {
    if (!ended.value && meetingId.value) {
        runCommand('meeting.open', {meetingid: meetingId.value, name: name.value})
    }
}
</script>

<template>
    <ul class="min-w-[220px] px-1.5 py-1 text-[14px] leading-5" :class="{'opacity-70': ended}">
        <li class="mb-4 flex flex-col items-start">
            <em class="pb-0.5 font-bold not-italic">{{ $L('会议主题') }}</em>
            {{ name }}
        </li>
        <li class="mb-4 flex flex-col items-start">
            <em class="pb-0.5 font-bold not-italic">{{ $L('会议创建人') }}</em>
            <span class="flex items-center gap-1.5">
                <UserAvatar :userid="Number(msg.userid) || 0" :size="20" />
                <UserName :userid="Number(msg.userid) || 0" />
            </span>
        </li>
        <li class="mb-4 flex flex-col items-start">
            <em class="pb-0.5 font-bold not-italic">{{ $L('频道ID') }}</em>
            {{ meetingId.replace(/^(.{3})(.{3})(.*)$/, '$1 $2 $3') }}
        </li>
        <li
            class="group relative flex items-center pt-3 text-[12px] before:absolute before:inset-x-0 before:top-0 before:h-px before:origin-top before:scale-y-50"
            :class="[self ? 'before:bg-on-accent/80' : 'before:bg-separator', ended ? 'justify-center' : 'cursor-pointer']"
            @click="join"
        >
            <template v-if="ended">{{ $L('会议已结束') }}</template>
            <template v-else>
                {{ $L('点击加入会议') }}
                <DooIcon :icon="ChevronRight" class="scale-80 pl-0.5 text-[12px] transition-all duration-200 group-hover:pl-1" />
            </template>
        </li>
    </ul>
</template>
