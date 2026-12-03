<script setup lang="ts">
/**
 * 加载中：主色转圈图标，默认插槽放说明文字（如「正在上传文件...」）
 * fix 时铺满最近的定位父元素并盖一层半透明表面色（父元素需自带 relative）；size：default 20 / large 32
 */
import {LoaderCircle} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'

const {size = 'default'} = defineProps<{
    fix?: boolean
    size?: 'default' | 'large'
}>()
</script>

<template>
    <div
        role="status"
        aria-busy="true"
        class="flex-col items-center justify-center gap-2 text-primary"
        :class="fix ? 'absolute inset-0 z-8 flex bg-[color-mix(in_srgb,var(--color-surface)_75%,transparent)]' : 'inline-flex'"
    >
        <DooIcon :icon="LoaderCircle" class="animate-spin-slow motion-reduce:[animation-duration:2.4s]" :class="size === 'large' ? 'text-[32px]' : 'text-[20px]'" />
        <div v-if="$slots.default" class="text-center text-[13px] leading-[18px] text-text-2"><slot /></div>
    </div>
</template>
