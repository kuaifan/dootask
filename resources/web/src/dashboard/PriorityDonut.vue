<script setup lang="ts">
/**
 * 优先级分布环形图（SVG 自绘，代替旧版 ECharts）
 * - 从 9 点钟方向顺时针画，扇区间留缝、圆角，太小的扇区至少 3°
 * - 悬停放大并提示名称和数量，点击扇区抛出 select；没有数据时画一个空环
 * - 颜色用优先级颜色（半透明），走 CSS，换主题无需重画
 * 圆角做法：扇区几何向内缩 CORNER，再描一圈同色、圆角连接的 2×CORNER 粗边，外形回到原尺寸且四角为圆角
 */
import {computed, ref} from 'vue'
import {$L} from '@/i18n'
import {useTouch} from '@/ui/viewport'
import type {PriorityItem} from './team-rules'

const SIZE = 180
/** 悬停放大留的边 */
const MARGIN = 12
const OUTER = 90
const INNER = 70
const CORNER = 4
const PAD_ANGLE = 2.72
const MIN_ANGLE = 3
const START_ANGLE = 180

const {items, total} = defineProps<{
    items: PriorityItem[]
    total: number
}>()

const emit = defineEmits<{
    select: [item: PriorityItem]
}>()

const touch = useTouch()
const hover = ref(-1)
const tip = ref({x: 0, y: 0})

const center = SIZE / 2 + MARGIN
const view = SIZE + MARGIN * 2

function point(radius: number, degree: number): string {
    const rad = degree * Math.PI / 180
    return `${(center + radius * Math.cos(rad)).toFixed(2)} ${(center + radius * Math.sin(rad)).toFixed(2)}`
}

/** 各扇区角度：按数量分配，不足 MIN_ANGLE 的补齐，其余按比例让出 */
function sweeps(values: number[]): number[] {
    const avail = 360 - PAD_ANGLE * values.length
    const sum = values.reduce((a, b) => a + b, 0)
    const raw = values.map(value => value / sum * avail)
    const small = raw.map(angle => angle < MIN_ANGLE)
    const reserved = small.filter(Boolean).length * MIN_ANGLE
    const largeSum = raw.reduce((acc, angle, index) => small[index] ? acc : acc + angle, 0)
    return raw.map((angle, index) => small[index] ? MIN_ANGLE : angle / largeSum * (avail - reserved))
}

function sector(start: number, sweep: number): string {
    const outer = OUTER - CORNER
    const inner = INNER + CORNER
    // 缩进的弧长 CORNER 换成各自半径上的角度
    const outerShrink = CORNER / outer * 180 / Math.PI
    const innerShrink = CORNER / inner * 180 / Math.PI
    const os = start + outerShrink
    const oe = start + Math.max(sweep - outerShrink, outerShrink)
    const is = start + innerShrink
    const ie = start + Math.max(sweep - innerShrink, innerShrink)
    const large = sweep > 180 ? 1 : 0
    return `M ${point(outer, os)} A ${outer} ${outer} 0 ${large} 1 ${point(outer, oe)} L ${point(inner, ie)} A ${inner} ${inner} 0 ${large} 0 ${point(inner, is)} Z`
}

const segments = computed(() => {
    if (items.length <= 1) {
        return []
    }
    const angles = sweeps(items.map(item => item.num))
    let cursor = START_ANGLE + PAD_ANGLE / 2
    return items.map((item, index) => {
        const path = sector(cursor, angles[index])
        cursor += angles[index] + PAD_ANGLE
        return {item, path}
    })
})

function color(item: PriorityItem): string {
    return item.color || 'var(--color-text-4)'
}

function onMove(event: PointerEvent, index: number) {
    if (touch.value) {
        return
    }
    const box = (event.currentTarget as SVGElement).ownerSVGElement?.parentElement?.getBoundingClientRect()
    hover.value = index
    if (box) {
        tip.value = {x: event.clientX - box.left, y: event.clientY - box.top}
    }
}

const hoverItem = computed(() => items[hover.value])
</script>

<template>
    <div class="relative size-[180px] shrink-0">
        <svg
            class="absolute -top-3 -left-3 size-[204px] overflow-visible"
            :viewBox="`0 0 ${view} ${view}`"
            role="img"
            :aria-label="$L('优先级分布')"
            @pointerleave="hover = -1"
        >
            <circle
                v-if="items.length === 0"
                :cx="center"
                :cy="center"
                :r="(OUTER + INNER) / 2"
                fill="none"
                class="stroke-fill-pressed"
                :stroke-width="OUTER - INNER"
            />
            <circle
                v-else-if="items.length === 1"
                :cx="center"
                :cy="center"
                :r="(OUTER + INNER) / 2"
                fill="none"
                opacity="0.55"
                :stroke="color(items[0])"
                :stroke-width="OUTER - INNER"
                class="origin-center cursor-pointer transition-transform duration-200 [transform-box:view-box]"
                :class="hover === 0 && 'scale-[1.11]'"
                @pointermove="onMove($event, 0)"
                @click="emit('select', items[0])"
            />
            <path
                v-for="(segment, index) in segments"
                :key="segment.item.level"
                :d="segment.path"
                :fill="color(segment.item)"
                :stroke="color(segment.item)"
                :stroke-width="CORNER * 2"
                stroke-linejoin="round"
                opacity="0.55"
                class="origin-center cursor-pointer transition-transform duration-200 [transform-box:view-box]"
                :class="hover === index && 'scale-[1.11]'"
                @pointermove="onMove($event, index)"
                @click="emit('select', segment.item)"
            />
        </svg>
        <div class="pointer-events-none absolute inset-x-6 inset-y-9 flex flex-col items-center justify-center text-center text-[14px] text-text-2">
            <strong class="max-w-full leading-[1.2] font-bold wrap-anywhere text-text" :class="String(total).length > 5 ? 'text-[24px]' : 'text-[40px]'">{{ total }}</strong>
            <span>{{ $L('未完成任务') }}</span>
        </div>
        <div
            v-if="hoverItem"
            class="pointer-events-none absolute z-1 flex items-center gap-2 rounded-lg bg-surface-overlay px-2.5 py-1.5 text-[12px] whitespace-nowrap text-text shadow-md"
            :style="{left: `${tip.x + 12}px`, top: `${tip.y + 12}px`}"
        >
            <i class="size-2 shrink-0 rounded-full" :style="{backgroundColor: color(hoverItem)}" />
            <span>{{ hoverItem.name }}</span>
            <strong class="font-semibold tabular-nums">{{ hoverItem.num }}</strong>
        </div>
    </div>
</template>
