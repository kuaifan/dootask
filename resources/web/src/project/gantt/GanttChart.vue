<script setup lang="ts">
/**
 * 甘特图：左栏任务名、右侧时间轴（月份行 + 日期行）与时间条
 * - 横向：滚轮横滑或 Shift + 滚轮平移，Ctrl / ⌘ + 滚轮以指针处为中心缩放；拖动时间轴空白处平移，双指捏合缩放
 * - 纵向：左右两栏在同一个滚动容器里，表头贴顶（时间轴用 overflow-clip，hidden 会让贴顶失效）
 * - 时间条：拖中间改整段时间，拖两端改开始 / 结束；只读时只能点开；移动不到 3px 算点击（打开任务）
 * - 竖屏默认收起左栏；收起或竖屏时点左栏任务名只定位不打开
 */
import {computed, reactive, ref, useTemplateRef} from 'vue'
import {useResizeObserver} from '@vueuse/core'
import {ListIndentDecrease, ListIndentIncrease, LocateFixed} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import {barBox, clampDayWidth, dateCells, DEFAULT_DAY_WIDTH, dragTime, locateOffset, monthCells, WEEK_VISIBLE_WIDTH, zoomOffset, type DragMode, type GanttRow, type TimeRange} from './gantt'

const {rows, readonly = false, menuWidth} = defineProps<{
    rows: GanttRow[]
    readonly?: boolean
    /** 左栏宽度 */
    menuWidth: number
}>()

const emit = defineEmits<{
    change: [id: number, time: TimeRange]
    open: [id: number]
}>()

/** 移动超过这个距离才算拖动，否则算点击 */
const CLICK_SLOP = 3

const origin = serverNow().startOf('day')
const originMs = origin.valueOf()

const view = useTemplateRef<HTMLElement>('view')
const viewWidth = ref(0)
const dayWidth = ref(DEFAULT_DAY_WIDTH)
/** 视图左边缘离今天 0 点的像素：默认今天前留一天 */
const offset = ref(-DEFAULT_DAY_WIDTH)
const maximized = ref(windowState.portrait)

useResizeObserver(view, ([entry]) => viewWidth.value = entry.contentRect.width)

const weekdays = computed(() => [$L('星期日'), $L('星期一'), $L('星期二'), $L('星期三'), $L('星期四'), $L('星期五'), $L('星期六')])
const dates = computed(() => viewWidth.value > 0 ? dateCells(origin, offset.value, dayWidth.value, viewWidth.value) : [])
const months = computed(() => viewWidth.value > 0 ? monthCells(origin, offset.value, dayWidth.value, viewWidth.value) : [])
const showWeek = computed(() => dayWidth.value > WEEK_VISIBLE_WIDTH)

/** 正在拖动的时间条 */
const drag = ref<{id: number, mode: DragMode, dx: number} | null>(null)

function displayTime(row: GanttRow): TimeRange {
    const current = drag.value
    if (current && current.id === row.id) {
        return dragTime(row.time, current.mode, current.dx, dayWidth.value) ?? row.time
    }
    return row.time
}

const bars = computed(() => rows.map(row => ({row, box: barBox(displayTime(row), originMs, offset.value, dayWidth.value, viewWidth.value)})))

function zoomAt(x: number, width: number) {
    const next = clampDayWidth(width)
    if (next !== dayWidth.value) {
        offset.value = zoomOffset(offset.value, x, dayWidth.value, next)
        dayWidth.value = next
    }
}

function locate(row: GanttRow) {
    offset.value = locateOffset(row.time.start, originMs, dayWidth.value)
}

function onRowClick(row: GanttRow) {
    if (windowState.portrait) {
        locate(row)
    } else {
        emit('open', row.id)
    }
}

function viewX(clientX: number): number {
    return clientX - (view.value?.getBoundingClientRect().left ?? 0)
}

function onWheel(event: WheelEvent) {
    if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        zoomAt(viewX(event.clientX), dayWidth.value * Math.exp(-event.deltaY / 300))
        return
    }
    const dx = event.shiftKey ? event.deltaX || event.deltaY : event.deltaX
    if (Math.abs(dx) > Math.abs(event.shiftKey ? 0 : event.deltaY)) {
        event.preventDefault()
        offset.value += dx
    }
}

/**
 * 指针手势：按下时间条为拖动（或点击），按在别处为平移；第二根手指按下转为捏合缩放
 */
const pointers = reactive(new Map<number, number>())
let gesture: {kind: 'bar', id: number, mode: DragMode, startX: number, moved: boolean} | {kind: 'pan', lastX: number} | {kind: 'pinch', distance: number} | null = null

function pinchState() {
    const [a, b] = [...pointers.values()]
    return {distance: Math.abs(a - b), center: (a + b) / 2}
}

function onPointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) {
        return
    }
    pointers.set(event.pointerId, event.clientX)
    if (pointers.size === 2) {
        drag.value = null
        gesture = {kind: 'pinch', distance: Math.max(1, pinchState().distance)}
        return
    }
    if (pointers.size > 2) {
        return
    }
    const origin = event.target as HTMLElement
    const target = origin.closest<HTMLElement>('[data-bar]')
    if (target) {
        event.preventDefault()
        const mode = (origin.closest<HTMLElement>('[data-mode]')?.dataset.mode ?? 'move') as DragMode
        gesture = {kind: 'bar', id: Number(target.dataset.bar), mode, startX: event.clientX, moved: false}
    } else {
        gesture = {kind: 'pan', lastX: event.clientX}
    }
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) {
        return
    }
    pointers.set(event.pointerId, event.clientX)
    if (!gesture) {
        return
    }
    if (gesture.kind === 'pinch') {
        if (pointers.size === 2) {
            const {distance, center} = pinchState()
            zoomAt(viewX(center), dayWidth.value * Math.max(1, distance) / gesture.distance)
            gesture.distance = Math.max(1, distance)
        }
        return
    }
    if (gesture.kind === 'pan') {
        offset.value -= event.clientX - gesture.lastX
        gesture.lastX = event.clientX
        return
    }
    const dx = event.clientX - gesture.startX
    if (!gesture.moved && Math.abs(dx) < CLICK_SLOP) {
        return
    }
    gesture.moved = true
    if (!readonly) {
        drag.value = {id: gesture.id, mode: gesture.mode, dx}
    }
}

function onPointerUp(event: PointerEvent) {
    if (!pointers.delete(event.pointerId)) {
        return
    }
    const current = gesture
    if (current?.kind === 'bar' && event.type === 'pointerup') {
        if (!current.moved) {
            emit('open', current.id)
        } else if (drag.value) {
            const row = rows.find(({id}) => id === current.id)
            const time = row && dragTime(row.time, drag.value.mode, drag.value.dx, dayWidth.value)
            if (row && time) {
                emit('change', row.id, time)
            }
        }
    }
    drag.value = null
    // 捏合松开一根手指后，剩下那根接着平移
    gesture = pointers.size === 1 && current?.kind === 'pinch' ? {kind: 'pan', lastX: [...pointers.values()][0]} : null
}
</script>

<template>
    <div class="absolute inset-0 overflow-x-hidden overflow-y-auto" @wheel="onWheel">
        <div class="flex min-h-full">
            <!-- 左栏 -->
            <div v-show="!maximized" class="shrink-0 border-r border-separator bg-surface" :style="{width: `${menuWidth}px`}">
                <!-- fill 是半透明色，叠在不透明的 surface 上，免得滚上来的任务名透出来 -->
                <div class="sticky top-0 z-3 flex h-[76px] items-center bg-surface bg-[linear-gradient(var(--color-fill),var(--color-fill))] pt-[26px] pl-3">
                    <div class="min-w-0 flex-1 truncate leading-[22px] font-semibold text-text">{{ $L('任务名称') }}</div>
                    <slot name="titleTool" />
                </div>
                <div
                    v-for="row in rows"
                    :key="row.id"
                    class="group flex h-10 cursor-pointer items-center border-b border-separator pl-3"
                    @click="onRowClick(row)"
                >
                    <span v-if="row.overdue" class="mr-1 shrink-0 rounded-[3px] bg-danger px-[3px] py-px text-[12px] leading-[18px] text-on-accent">{{ $L('已超期') }}</span>
                    <span class="min-w-0 flex-1 truncate pr-3 text-text" :class="{'line-through': row.complete, 'font-semibold': row.overdue}">{{ row.label }}</span>
                    <span
                        class="hidden w-8 shrink-0 items-center justify-center self-stretch text-[16px] text-text-3 group-hover:flex touch:flex"
                        @click.stop="locate(row)"
                    >
                        <DooIcon :icon="LocateFixed" />
                    </span>
                </div>
            </div>

            <!-- 时间轴 -->
            <div
                ref="view"
                class="relative min-w-0 flex-1 touch-pan-y overflow-clip select-none"
                @pointerdown="onPointerDown"
                @pointermove="onPointerMove"
                @pointerup="onPointerUp"
                @pointercancel="onPointerUp"
            >
                <!-- 日期分隔线与周末底色 -->
                <div class="pointer-events-none absolute inset-0">
                    <div
                        v-for="cell in dates"
                        :key="cell.key"
                        class="absolute inset-y-0 border-r border-separator"
                        :class="(cell.weekday === 0 || cell.weekday === 6) && 'bg-fill-hover'"
                        :style="{left: `${cell.left}px`, width: `${cell.width}px`}"
                    />
                </div>

                <!-- 表头：月份 + 日期 -->
                <div class="sticky top-0 z-2 h-[76px] cursor-move bg-surface">
                    <div class="relative h-[26px] overflow-hidden bg-fill text-[14px] text-text">
                        <div
                            v-for="cell in months"
                            :key="cell.key"
                            class="absolute inset-y-0 truncate border-r border-separator px-1.5 pt-1.5 leading-none"
                            :style="{left: `${cell.left}px`, width: `${cell.width}px`}"
                        >
                            {{ cell.label }}
                        </div>
                    </div>
                    <div class="relative h-[50px] overflow-hidden bg-fill text-text">
                        <div
                            v-for="cell in dates"
                            :key="cell.key"
                            class="absolute inset-y-0 flex flex-col items-center justify-center overflow-hidden border-r border-separator"
                            :class="(cell.weekday === 0 || cell.weekday === 6) && 'bg-fill-hover'"
                            :style="{left: `${cell.left}px`, width: `${cell.width}px`}"
                        >
                            <div class="text-[18px] leading-7">{{ cell.day }}</div>
                            <div v-if="showWeek" class="text-[13px] leading-4 font-light whitespace-nowrap">{{ weekdays[cell.weekday] }}</div>
                        </div>
                    </div>
                    <button
                        type="button"
                        class="absolute top-full left-0 flex cursor-pointer items-center rounded-br-[9px] bg-surface/50 px-3.5 py-2 text-[20px] text-text-2 hover:bg-surface hover:shadow-sm"
                        @pointerdown.stop
                        @click="maximized = !maximized"
                    >
                        <DooIcon :icon="maximized ? ListIndentIncrease : ListIndentDecrease" />
                    </button>
                </div>

                <!-- 任务行与时间条 -->
                <div v-for="{row, box} in bars" :key="row.id" class="relative h-10 border-b border-separator">
                    <div
                        :data-bar="row.id"
                        class="group absolute top-1 flex h-8 items-center rounded-[18px] p-1 text-on-accent"
                        :class="readonly ? 'cursor-pointer' : 'cursor-grab touch-none active:cursor-grabbing'"
                        :style="{left: `${box.left}px`, width: `${box.width}px`, background: row.color || 'var(--color-primary)'}"
                    >
                        <div class="mr-2.5 ml-1 min-w-0 flex-1 truncate text-[14px]" :style="{paddingLeft: `${box.paddingLeft}px`, paddingRight: `${box.paddingRight}px`}">{{ row.label }}</div>
                        <template v-if="!readonly">
                            <div data-mode="start" class="absolute top-[5px] left-[5px] hidden h-[22px] w-2 cursor-ew-resize rounded-sm bg-on-accent/10 group-hover:block touch:block" />
                            <div data-mode="end" class="absolute top-[5px] right-[5px] hidden h-[22px] w-2 cursor-ew-resize rounded-sm bg-on-accent/10 group-hover:block touch:block" />
                        </template>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
