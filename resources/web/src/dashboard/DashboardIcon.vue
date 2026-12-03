<script setup lang="ts">
/**
 * 仪表盘线性小图标（表头、折叠箭头等），图片在 public/images/dashboard/
 */
import {apiUrl} from '@/platform/url'

export type DashboardIconName = 'calendar' | 'owner' | 'priority' | 'project' | 'status' | 'subtask' | 'task'

const {name, size = 14} = defineProps<{
    name: DashboardIconName
    size?: number
}>()
</script>

<template>
    <img class="inline-block shrink-0" :src="apiUrl(`../images/dashboard/${name}.svg`)" :width="size" :height="size" alt="">
</template>
