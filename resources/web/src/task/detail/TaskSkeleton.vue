<script setup lang="ts">
/**
 * 任务详情骨架屏：本地已有任务数据时先画出顶栏和标题，其余占位；会有右侧讨论栏时留出位置（宽度同讨论栏）
 */
import {computed} from 'vue'
import type {Task} from '../types'
import {hasDiscussionColumn, useDiscussionWidth} from './discussion'
import TaskHead from './TaskHead.vue'

const {task, sticky = false, modal = false} = defineProps<{
    task: Task
    sticky?: boolean
    /** 在任务弹窗里（同 TaskDetail） */
    modal?: boolean
}>()

const column = computed(() => hasDiscussionColumn(task, modal))
const width = useDiscussionWidth()
</script>

<template>
    <div class="flex min-h-[120px]" :class="column ? 'flex-row' : 'flex-col'">
        <div class="flex min-w-0 flex-1 flex-col">
            <TaskHead :task readonly :sticky :page-menu="sticky" :modal="modal && !column" />
            <div class="mt-[18px] ml-[5px] text-[24px] leading-[1.4] font-medium break-all text-text">{{ task.name }}</div>
            <div class="mt-4 ml-[5px] flex flex-col gap-3.5 pb-4">
                <div class="flex flex-col gap-2">
                    <div class="h-3.5 w-[92%] rounded-sm bg-skeleton" />
                    <div class="h-3.5 w-[58%] rounded-sm bg-skeleton" />
                </div>
                <div class="flex items-center gap-3"><div class="h-3.5 w-14 rounded-sm bg-skeleton" /><div class="h-[26px] w-16 rounded bg-skeleton" /></div>
                <div class="flex items-center gap-3"><div class="h-3.5 w-11 rounded-sm bg-skeleton" /><div class="size-7 rounded-full bg-skeleton" /></div>
                <div class="flex items-center gap-3">
                    <div class="h-3.5 w-16 rounded-sm bg-skeleton" />
                    <div class="size-7 rounded-full bg-skeleton" />
                    <div class="size-7 rounded-full bg-skeleton" />
                </div>
                <div class="h-3.5 w-[62%] rounded-sm bg-skeleton" />
            </div>
        </div>
        <div v-if="column" class="ml-[18px] shrink-0 border-l border-separator" :style="{width: `${width}px`}" />
    </div>
</template>
