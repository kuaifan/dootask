<script setup lang="ts">
/**
 * 还没发出去的消息（本地临时消息）：发送中转圈，失败显示警示图标
 */
import {CircleAlert, LoaderCircle} from 'lucide-vue-next'

defineProps<{
    error: boolean
}>()
</script>

<template>
    <div class="flex h-6 items-center text-[20px]">
        <DooIcon :icon="error ? CircleAlert : LoaderCircle" class="m-0.5" :class="{'animate-spin-slow': !error}" />
    </div>
</template>
