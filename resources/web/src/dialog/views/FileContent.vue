<script setup lang="ts">
/**
 * 文件消息
 * - 图片：按原图尺寸缩到 220 内（超长图服务端裁成 3:1），点击用查看器
 * - mp4（有尺寸）：封面或视频首帧 + 播放按钮，点击用查看器播放
 * - 其他：文件卡片（图标、名称最多两行、大小），点击确认下载；Electron 右下角显示本地状态（见 LocalFileButton）
 * - 上传中底部显示进度条
 */
import {computed} from 'vue'
import {Play} from 'lucide-vue-next'
import {isElectron} from '@/platform/env'
import {formatSize} from '@/utils/size'
import {dialogImages, downloadMessageFile, messageFile, viewMessageFile} from '../message-file'
import {fitImage} from '@/media/fit-image'
import type {DialogMessage} from '../types'
import {useMessageListContext} from './context'
import LocalFileButton from './LocalFileButton.vue'

const {message} = defineProps<{
    message: DialogMessage
}>()

const LONG_RATIO = 3

const context = useMessageListContext()
const file = computed(() => messageFile(message))
const image = computed(() => file.value.type === 'img')
const video = computed(() => file.value.ext === 'mp4' && file.value.width > 0 && file.value.height > 0)
const size = computed(() => fitImage(file.value.thumb, file.value.width, file.value.height, {ratio: LONG_RATIO, cropLongOnly: true}))
const sizeStyle = computed(() => file.value.width > 0 && file.value.height > 0 ? {width: `${size.value.width}px`, height: `${size.value.height}px`} : undefined)

function view() {
    viewMessageFile(message, () => dialogImages(context.messages))
}
</script>

<template>
    <div class="relative">
        <img v-if="image" :src="size.src" :style="sizeStyle" class="flex max-h-[220px] max-w-[220px] cursor-pointer rounded-[6px]" alt="" @click="view">
        <button v-else-if="video" type="button" class="relative flex cursor-pointer" :style="sizeStyle" @click="view">
            <img v-if="file.thumb" :src="file.thumb" class="size-full rounded-[6px]" alt="">
            <video v-else :src="file.path" class="size-full rounded-[6px]" preload="metadata" />
            <span class="absolute inset-0 flex items-center justify-center">
                <span class="flex size-[42px] items-center justify-center rounded-full border-2 border-on-accent bg-media-scrim/30 text-[22px] text-on-accent">
                    <DooIcon :icon="Play" fill />
                </span>
            </span>
        </button>
        <div v-else class="relative flex w-[220px] max-w-full cursor-pointer items-center rounded-[3px] bg-surface px-3.5 py-2.5" @click="downloadMessageFile(message)">
            <img :src="file.thumb" class="w-9 shrink-0" alt="">
            <div class="ml-3 flex min-w-0 flex-col justify-center pr-6">
                <div class="line-clamp-2 text-[14px] leading-[18px] break-all text-text" :title="file.name">{{ file.name }}</div>
                <div class="pt-1 text-[14px] text-text-2">{{ formatSize(file.size) }}</div>
            </div>
            <LocalFileButton v-if="isElectron && message.created_at" :msg-id="message.id" class="absolute right-2 bottom-2" />
        </div>
        <div v-if="file.percentage" class="absolute inset-x-0.5 bottom-0.5 h-0.5 overflow-hidden rounded-[3px]">
            <span class="absolute inset-y-0 left-0 bg-status-end" :style="{width: `${file.percentage}%`}" />
        </div>
    </div>
</template>
