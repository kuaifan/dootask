<script setup lang="ts">
/**
 * 优先级标签：浅色主题实底白字，深色主题透明底、优先级色的边框和文字（优先级颜色是系统设置里的业务数据）
 *
 * <TaskPriorityTag :color="task.p_color">{{ task.p_name }}</TaskPriorityTag>
 */
import {computed} from 'vue'
import {themeName} from '@/system/theme'

const {color} = defineProps<{
    color?: string | null
}>()

/* eslint-disable-next-line local/no-hardcoded-color -- 没设优先级时的底色，同旧版 */
const FALLBACK = '#7dbeea'

const style = computed(() => {
    const base = color || FALLBACK
    return themeName.value === 'dark'
        ? {color: base, borderColor: base}
        : {backgroundColor: base, borderColor: base}
})
</script>

<template>
    <span class="inline-block max-w-full truncate rounded-[3px] border px-[5px] py-0.5 text-[13px] leading-normal" :class="themeName !== 'dark' && 'text-on-accent'" :style="style"><slot /></span>
</template>
