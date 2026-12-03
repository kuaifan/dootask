<script setup lang="ts">
/**
 * 环形进度：size 为直径（默认 44），stroke-width 为环宽（默认 4）；轨道取进度色的淡色
 * 中间默认显示百分比，默认插槽可换成自定义内容；到 100 自动变成功色，status="danger" 为失败
 *
 * <DooProgressCircle :percent="rate" :size="56" />
 */
import {computed} from 'vue'
import {PROGRESS_COLOR, progressStatus, progressValue, type ProgressStatus} from './progress'

const {percent = 0, status = 'normal', size = 44, strokeWidth = 4} = defineProps<{
    percent?: number
    status?: ProgressStatus
    size?: number
    strokeWidth?: number
}>()

defineSlots<{
    default?(): unknown
}>()

const value = computed(() => progressValue(percent))
const color = computed(() => PROGRESS_COLOR[progressStatus(status, value.value)])
const radius = computed(() => (size - strokeWidth) / 2)
const circumference = computed(() => 2 * Math.PI * radius.value)
</script>

<template>
    <div
        class="relative inline-flex shrink-0"
        :style="{width: `${size}px`, height: `${size}px`, '--progress-color': color}"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="value"
    >
        <svg class="size-full -rotate-90 fill-none" :viewBox="`0 0 ${size} ${size}`">
            <circle
                class="stroke-[color-mix(in_srgb,var(--progress-color)_20%,transparent)]"
                :cx="size / 2"
                :cy="size / 2"
                :r="radius"
                :stroke-width="strokeWidth"
            />
            <circle
                class="stroke-(--progress-color) transition-[stroke-dashoffset,stroke] duration-200 ease-linear motion-reduce:transition-none"
                stroke-linecap="round"
                :cx="size / 2"
                :cy="size / 2"
                :r="radius"
                :stroke-width="strokeWidth"
                :stroke-dasharray="circumference"
                :stroke-dashoffset="circumference * (1 - value / 100)"
            />
        </svg>
        <div class="absolute inset-0 flex items-center justify-center text-[12px] text-(--progress-color) tabular-nums">
            <slot>{{ value }}%</slot>
        </div>
    </div>
</template>
