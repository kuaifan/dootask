<script setup lang="ts">
/**
 * 任务状态圆圈：未完成空心圆、已完成实心勾选圆，操作中转圈；点击弹出任务操作菜单（task.operation）
 * 图标大小跟随 font-size（默认 16px）；默认插槽放在圆圈右边，点它同样弹出菜单（如移动任务里已选的状态标签）
 *
 * <TaskMenu :task="task" keep-completed />
 * <TaskMenu :task="draft" :project-id="target" :colors="false" :actions="false" @update="onStatus" />  只选状态
 */
import {computed, type Component} from 'vue'
import {Circle, CircleCheck, LoaderCircle} from 'lucide-vue-next'
import {runCommand} from '@/shell/commands'
import type {Placement} from '@/ui/popper'
import {busyTasks} from './actions'
import type {Task, TaskChange} from './types'

const {task, colors = true, actions = true, placement = 'bottom', ...props} = defineProps<{
    task: Task
    projectId?: number
    colors?: boolean
    actions?: boolean
    keepCompleted?: boolean
    placement?: Placement
    /** 外部的加载中（如任务还没拉完） */
    loading?: boolean
    /** 换掉默认的未完成 / 已完成图标 */
    icon?: Component
    completedIcon?: Component
}>()

const emit = defineEmits<{
    update: [data: TaskChange]
}>()

const busy = computed(() => props.loading || busyTasks.has(task.id))

function open(event: MouseEvent) {
    runCommand('task.operation', {
        target: event.currentTarget as Element,
        task,
        projectId: props.projectId,
        colors,
        actions,
        keepCompleted: props.keepCompleted,
        placement,
        onUpdate: data => emit('update', data),
    })
}
</script>

<template>
    <span class="relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 text-[16px]" @click.stop="open">
        <DooIcon v-if="busy" :icon="LoaderCircle" class="animate-spin text-text-3" />
        <DooIcon v-else-if="task.complete_at" :icon="completedIcon ?? CircleCheck" :solid="!completedIcon" class="text-primary" />
        <DooIcon v-else :icon="icon ?? Circle" class="text-text-4" />
        <slot />
    </span>
</template>
