<script setup lang="ts">
/**
 * 图标：渲染 lucide-vue-next 的图标组件，尺寸跟随 font-size（1em 方框、基线下沉 0.125em），颜色跟随 color
 *
 * import {Lock} from 'lucide-vue-next'
 * <DooIcon :icon="Lock"/>
 * <DooIcon :icon="Star" fill/>            实心填充（如已收藏）
 * <DooIcon :icon="CircleCheck" solid/>    实心圆形状态图标（lucide 的 Circle* 图标，外圆是第一个子元素）：外圆填充、里面的符号用实底上的文字色
 */
import type {Component} from 'vue'

const {strokeWidth = 1.75} = defineProps<{
    icon: Component
    strokeWidth?: number
    fill?: boolean
    solid?: boolean
}>()
</script>

<template>
    <component
        :is="icon"
        :stroke-width="strokeWidth"
        :fill="fill ? 'currentColor' : 'none'"
        class="inline-block size-[1em] shrink-0 align-[-0.125em]"
        :class="solid && '[&>circle:first-child]:fill-current [&_line]:stroke-on-accent [&_path]:stroke-on-accent'"
        aria-hidden="true"
    />
</template>
