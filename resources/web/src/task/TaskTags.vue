<script setup lang="ts">
/**
 * 任务标签（看板卡片、任务详情）：圆角色块，配色见 tag-colors
 *
 * <TaskTags :tags="task.task_tag" />
 */
import {tagStyle} from './tag-colors'
import type {TaskTag} from './types'

const {tags} = defineProps<{
    tags: TaskTag[]
}>()
</script>

<template>
    <ul class="flex flex-wrap gap-2">
        <li
            v-for="(tag, index) in tags"
            :key="tag.name"
            class="inline-flex h-6 max-w-[200px] cursor-default items-center truncate rounded-xl px-2.5 text-[13px] leading-none select-none"
            :style="tagStyle(tag.color, index)"
        >
            {{ tag.name }}
        </li>
    </ul>
</template>
