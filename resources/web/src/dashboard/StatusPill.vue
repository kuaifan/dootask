<script setup lang="ts">
/**
 * 任务工作流状态胶囊（配色规则见 status.ts）
 */
import {computed} from 'vue'
import {taskStatus, type StatusTask} from './status'

const {task} = defineProps<{
    task: StatusTask
}>()

const status = computed(() => taskStatus(task))
</script>

<template>
    <em
        class="inline-block max-w-full truncate rounded-full px-2 py-0.5 text-[11.5px] leading-[1.4] whitespace-nowrap not-italic"
        :class="status.tone ? 'bg-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] text-(--flow-tone)' : 'bg-dashboard-fill text-text-2'"
        :style="status.tone ? {'--flow-tone': status.tone} : undefined"
    >{{ status.label }}</em>
</template>
