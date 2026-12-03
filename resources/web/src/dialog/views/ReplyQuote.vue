<script setup lang="ts">
/**
 * 气泡里的回复引用：左侧竖条 + 被回复人 + 摘要（最多两行）；被回复的是图片时显示缩略图（最大 40px）
 */
import {computed} from 'vue'
import UserName from '@/user/UserName.vue'
import {messageDesc} from '../message-desc'
import type {DialogMessage} from '../types'

const {data, self} = defineProps<{
    data: DialogMessage
    self: boolean
}>()

const THUMB_SIZE = 40

const nickname = computed(() => data.userid === -1 && typeof data.msg?.nickname === 'string' ? data.msg.nickname : '')

const thumb = computed(() => {
    const msg = data.msg
    if (data.type !== 'file' || msg?.type !== 'img' || typeof msg.thumb !== 'string') {
        return null
    }
    const width = Number(msg.width) || THUMB_SIZE
    const height = Number(msg.height) || THUMB_SIZE
    const scale = Math.min(1, THUMB_SIZE / Math.max(width, height))
    return {src: msg.thumb, width: Math.round(width * scale), height: Math.round(height * scale)}
})
</script>

<template>
    <div class="relative mb-1 cursor-pointer pl-[9px] before:absolute before:inset-y-0 before:left-0 before:w-[2.4px] before:rounded-sm" :class="self ? 'before:bg-on-accent' : 'before:bg-primary/70'">
        <div class="h-5 truncate text-[13px] leading-5 font-medium" :class="{'text-primary': !self}">
            <UserName :userid="data.userid" :name="nickname" />
        </div>
        <img v-if="thumb" :src="thumb.src" :width="thumb.width" :height="thumb.height" class="rounded-sm object-cover" alt="">
        <div v-else class="line-clamp-2 text-[13px] break-all">{{ messageDesc(data) }}</div>
    </div>
</template>
