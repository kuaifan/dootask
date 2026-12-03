<script setup lang="ts">
/**
 * 位置消息：名称、地址（最多两行），下面是地图缩略图（铺满气泡底部，按 600 内的尺寸铺背景）
 */
import {computed} from 'vue'
import type {DialogMessage} from '../types'

const {message} = defineProps<{
    message: DialogMessage
}>()

/** 地图缩略图背景的最长边 */
const PREVIEW_SIZE = 600

const msg = computed(() => message.msg ?? {})
const str = (value: unknown) => typeof value === 'string' ? value : ''

const previewStyle = computed(() => {
    const thumb = str(msg.value.thumb)
    if (!thumb) {
        return undefined
    }
    const width = Number(msg.value.width) || 0
    const height = Number(msg.value.height) || 0
    const scale = width > 0 && height > 0 ? Math.min(1, PREVIEW_SIZE / Math.max(width, height)) : 0
    return {
        backgroundImage: `url(${thumb})`,
        backgroundSize: scale ? `${Math.trunc(width * scale)}px ${Math.trunc(height * scale)}px` : undefined,
    }
})
</script>

<template>
    <div class="w-[260px] max-w-full">
        <div class="truncate text-[14px] leading-5">{{ str(msg.title) }}</div>
        <div v-if="msg.address" class="line-clamp-2 text-[12px] leading-[18px] opacity-60">{{ str(msg.address) }}</div>
        <div class="-mx-2 mt-1 -mb-2 h-[110px] w-[calc(100%+16px)] rounded-b-[6px] bg-cover bg-center bg-no-repeat" :style="previewStyle" />
    </div>
</template>
