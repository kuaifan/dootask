<script setup lang="ts">
/**
 * 进度条：默认占满父级宽度，右侧显示百分比（hide-info 隐藏）；到 100 自动变成功色，status="danger" 为失败
 * 轨道用半透明填充，深浅色都能看清；stroke-width 为条高（默认 6）
 *
 * <DooProgress :percent="item.percentage" :stroke-width="4" />
 */
import {computed} from 'vue'
import {PROGRESS_COLOR, progressStatus, progressValue, type ProgressStatus} from './progress'

const {percent = 0, status = 'normal', strokeWidth = 6} = defineProps<{
    percent?: number
    status?: ProgressStatus
    strokeWidth?: number
    hideInfo?: boolean
}>()

const value = computed(() => progressValue(percent))
const color = computed(() => PROGRESS_COLOR[progressStatus(status, value.value)])
</script>

<template>
    <div
        class="flex w-full min-w-0 items-center gap-1.5"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="value"
    >
        <div class="min-w-0 flex-1 overflow-hidden rounded-full bg-fill" :style="{height: `${strokeWidth}px`}">
            <div
                class="h-full rounded-[inherit] transition-[width,background-color] duration-200 ease-linear motion-reduce:transition-none"
                :style="{width: `${value}%`, backgroundColor: color}"
            />
        </div>
        <span v-if="!hideInfo" class="min-w-[3em] shrink-0 text-right text-[12px] leading-none text-text-3 tabular-nums">{{ value }}%</span>
    </div>
</template>
