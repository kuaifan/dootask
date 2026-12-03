<script setup lang="ts">
/**
 * 语音消息：时长 + 喇叭（宽度随时长变长），点击播放 / 停止，播放中喇叭逐格动；自己发的左右镜像
 * - 带转写文字时分隔线下显示，有译文时再接译文（MessageTranslation.vue）
 */
import {computed, ref, watch} from 'vue'
import {useIntervalFn} from '@vueuse/core'
import {Volume, Volume1, Volume2} from 'lucide-vue-next'
import {playingRecord, toggleRecord} from '../record-player'
import type {DialogMessage} from '../types'
import MessageTranslation from './MessageTranslation.vue'

const {message, self} = defineProps<{
    message: DialogMessage
    self: boolean
}>()

const BASE_WIDTH = 50
const MAX_EXTRA_WIDTH = 180
/** 每多这么多毫秒宽 1px */
const MS_PER_PX = 200
const FRAMES = [Volume2, Volume, Volume1]
const FRAME_INTERVAL = 333

const msg = computed(() => message.msg ?? {})
const path = computed(() => typeof msg.value.path === 'string' ? msg.value.path : '')
const duration = computed(() => Number(msg.value.duration) || 0)
const text = computed(() => typeof msg.value.text === 'string' ? msg.value.text : '')
const playing = computed(() => !!path.value && playingRecord.value === path.value)
const width = computed(() => BASE_WIDTH + Math.min(MAX_EXTRA_WIDTH, Math.floor(duration.value / MS_PER_PX)))

/** 1:05″ / 8″（不足 1 秒按 1 秒） */
const durationText = computed(() => {
    const minutes = Math.floor(duration.value / 60000)
    const seconds = Math.floor(duration.value / 1000) % 60
    return minutes > 0 ? `${minutes}:${seconds}″` : `${Math.max(1, seconds)}″`
})

const frame = ref(0)
const ticker = useIntervalFn(() => frame.value = (frame.value + 1) % FRAMES.length, FRAME_INTERVAL, {immediate: false})
const icon = computed(() => FRAMES[frame.value]!)

watch(playing, value => {
    frame.value = 0
    if (value) {
        ticker.resume()
    } else {
        ticker.pause()
    }
})

function onClick() {
    if (message.created_at) {
        toggleRecord(path.value)
    }
}
</script>

<template>
    <div class="text-[14px]">
        <div
            class="flex max-w-full cursor-pointer items-center gap-1 leading-6"
            :class="self ? 'justify-end' : 'flex-row-reverse justify-end'"
            :style="{width: `${width}px`}"
            @click="onClick"
        >
            <span>{{ durationText }}</span>
            <DooIcon :icon="icon" class="scale-90 text-[16px]" :class="{'rotate-180': !self}" />
        </div>
        <template v-if="text">
            <div class="my-1.5 h-px scale-y-50" :class="self ? 'bg-on-accent/20' : 'bg-separator'" />
            <div class="leading-5 break-words whitespace-pre-wrap">{{ text }}</div>
        </template>
        <MessageTranslation :message="message" :self="self" plain />
    </div>
</template>
