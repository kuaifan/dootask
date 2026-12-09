<script setup lang="ts">
/**
 * 置顶消息栏：发送者 + 摘要、置顶人；点击定位到这条消息（定位中转圈），右侧叉号取消置顶（确认后提交）
 */
import {ref} from 'vue'
import {Pin, X} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import UserName from '@/user/UserName.vue'
import {messageDesc} from '../message-desc'
import {toggleTop} from '../top'
import type {DialogMessage} from '../types'

const {message, topUserid, locate, compact = false} = defineProps<{
    message: DialogMessage
    /** 置顶人 */
    topUserid: number
    locate: (msgId: number) => Promise<unknown>
    /** 聊天浮窗紧凑左右留白（12px） */
    compact?: boolean
}>()

const locating = ref(false)

async function onLocate() {
    if (locating.value) {
        return
    }
    locating.value = true
    try {
        await locate(message.id)
    } finally {
        locating.value = false
    }
}

function cancel() {
    dialog.confirm({
        content: $L('你确定取消置顶吗？'),
        onOk: () => toggleTop(message),
    })
}
</script>

<template>
    <div class="shrink-0 pt-2.5" :class="compact ? 'px-3' : 'px-4'">
        <div class="flex cursor-pointer rounded-[10px] border border-border bg-surface px-[5px] py-2.5 dark:border-transparent dark:shadow-sm" @click="onLocate">
            <div class="px-2.5 leading-[42px]">
                <DooIcon :icon="Pin" class="rounded-full bg-warning p-[5px] text-[26px] text-on-accent" />
            </div>
            <div class="min-w-0 flex-1 text-[14px]">
                <p class="mb-0.5 flex gap-1 leading-[22px] text-text">
                    <UserName :userid="message.userid ?? 0" class="shrink-0" />:
                    <span class="truncate">{{ messageDesc(message) }}</span>
                </p>
                <p class="flex gap-1 truncate text-[12px] text-text-3">
                    {{ $L('置顶人员') }}
                    <UserName :userid="topUserid" class="ml-2.5 text-primary" />
                </p>
            </div>
            <div class="flex items-center justify-end gap-2.5 px-2.5 text-[18px] text-text-2">
                <span class="flex size-[26px] items-center justify-center">
                    <span v-if="locating" class="size-[18px] animate-spin rounded-full border-2 border-fill-pressed border-t-primary" />
                    <svg v-else viewBox="0 0 1024 1024" class="size-[18px] fill-current" aria-hidden="true">
                        <path d="M266.6 940c-5.6 0-11.2-1.4-16.3-4.3-10.3-5.9-16.6-16.8-16.6-28.6V799.8H196c-61.8 0-112-50.2-112-112V195.9C84 134.2 134.2 84 195.9 84h584.2c61.7 0 112 50.2 112 111.9v198.4c0 18.2-14.7 32.9-32.9 32.9s-32.9-14.7-32.9-32.9V195.9c0-25.4-20.7-46.1-46.1-46.1H195.9c-25.4 0-46.1 20.7-46.1 46.1v491.9c0 25.4 20.7 46.1 46.1 46.1h70.6c18.2 0 32.9 14.7 32.9 32.9v82.4l136.2-80.9c15.6-9.3 35.8-4.1 45.1 11.5 9.3 15.6 4.1 35.8-11.5 45.1L283.4 935.4c-5.2 3.1-11 4.6-16.8 4.6z" />
                        <path d="M458.7 468.7h-85c-18.2 0-32.9-14.7-32.9-32.9s14.7-32.9 32.9-32.9h85c18.2 0 32.9 14.7 32.9 32.9 0 18.1-14.7 32.9-32.9 32.9zM907.1 575.2H588.8c-18.2 0-32.9-14.7-32.9-32.9s14.7-32.9 32.9-32.9h318.3c18.2 0 32.9 14.7 32.9 32.9s-14.7 32.9-32.9 32.9zM907.1 718H588.8c-18.2 0-32.9-14.7-32.9-32.9s14.7-32.9 32.9-32.9h318.3c18.2 0 32.9 14.7 32.9 32.9S925.3 718 907.1 718zM907.1 860.7H588.8c-18.2 0-32.9-14.7-32.9-32.9s14.7-32.9 32.9-32.9h318.3c18.2 0 32.9 14.7 32.9 32.9s-14.7 32.9-32.9 32.9z" />
                    </svg>
                </span>
                <button type="button" class="flex size-[26px] cursor-pointer items-center justify-center rounded-[3px] hover:bg-fill" :aria-label="$L('取消置顶')" @click.stop="cancel">
                    <DooIcon :icon="X" />
                </button>
            </div>
        </div>
    </div>
</template>
