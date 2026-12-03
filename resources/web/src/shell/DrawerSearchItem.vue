<script setup lang="ts">
/**
 * 抽屉列表页的一个筛选项：粗体标签在左、控件在右（输入框 168 宽，窄屏自适应）
 * - fit：按内容宽（下拉框），最宽 168
 */
const {fit = false} = defineProps<{
    label: string
    fit?: boolean
}>()

defineSlots<{
    default?(): unknown
}>()
</script>

<template>
    <div class="mb-3 flex items-center">
        <span class="shrink-0 font-semibold">{{ label }}</span>
        <div class="ml-1.5 narrow:w-auto" :class="fit ? 'max-w-42' : 'w-42 max-w-full'">
            <slot />
        </div>
    </div>
</template>
