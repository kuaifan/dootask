<script setup lang="ts">
/**
 * 工作流状态标签：未开始、进行中、待测试、已完成按状态配色；状态设了自定义颜色时用自定义颜色
 * 默认高 18px，large 高 20px（看板卡片标题前）
 */
import {computed} from 'vue'
import {flowTone, type FlowStatus} from './flow-tone'

const {name, status, color, large = false} = defineProps<{
    name: string
    large?: boolean
    status?: FlowStatus | string | null
    /** 自定义颜色（#RRGGBB） */
    color?: string | null
}>()

const tone = computed(() => flowTone(status, color))
</script>

<template>
    <span
        class="min-w-5 shrink-0 rounded-[3px] border text-center text-[12px]"
        :class="[large ? 'h-5 px-[3px] leading-[18px]' : 'h-[18px] px-0.5 leading-4', tone ? 'border-transparent bg-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] text-(--flow-tone)' : 'border-primary text-primary']"
        :style="tone ? {'--flow-tone': tone} : undefined"
    >{{ name }}</span>
</template>
