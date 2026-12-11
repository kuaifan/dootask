<script setup lang="ts">
/**
 * 滚动区域：鼠标设备隐藏系统滚动条，改画悬浮滚动条（悬停或滚动时出现，可拖动、点轨道翻页）；触屏用系统滚动条
 *
 * <DooScrollbar class="flex-1" content-class="flex flex-col" @scroll="onScroll">...</DooScrollbar>
 *
 * - 默认只能竖向滚动，x 打开横向
 * - content-class 加在包住内容的那层上（内容要 flex 排列、撑满高度时用）
 * - 暴露 scrollElement（真正滚动的元素），要读写滚动位置时用；overflowY 内容是否超出高度
 */
import {computed, onBeforeUnmount, reactive, ref, useTemplateRef, type HTMLAttributes} from 'vue'
import {useResizeObserver} from '@vueuse/core'
import {useTouch} from './viewport'

const {x = false, minSize = 20} = defineProps<{
    /** 允许横向滚动 */
    x?: boolean
    /** 滑块最小长度 */
    minSize?: number
    contentClass?: HTMLAttributes['class']
}>()

const emit = defineEmits<{
    scroll: [event: Event]
}>()

type Axis = 'x' | 'y'

const SCROLLING_HOLD = 1000

const touch = useTouch()
const content = useTemplateRef<HTMLElement>('content')
const inner = useTemplateRef<HTMLElement>('inner')

const metrics = reactive({clientWidth: 0, clientHeight: 0, scrollWidth: 0, scrollHeight: 0, scrollLeft: 0, scrollTop: 0})
const scrolling = ref(false)
const dragging = ref<Axis | null>(null)
let scrollingTimer: ReturnType<typeof setTimeout> | undefined
let dragStart = {pointer: 0, scroll: 0}

function measure() {
    const el = content.value
    if (el) {
        metrics.clientWidth = el.clientWidth
        metrics.clientHeight = el.clientHeight
        metrics.scrollWidth = el.scrollWidth
        metrics.scrollHeight = el.scrollHeight
        metrics.scrollLeft = el.scrollLeft
        metrics.scrollTop = el.scrollTop
    }
}

useResizeObserver(content, measure)
useResizeObserver(inner, measure)

/** 一个方向的滑块：长度、位置（px）；内容没超出时为 null */
function thumb(axis: Axis) {
    const client = axis === 'y' ? metrics.clientHeight : metrics.clientWidth
    const size = axis === 'y' ? metrics.scrollHeight : metrics.scrollWidth
    const offset = axis === 'y' ? metrics.scrollTop : metrics.scrollLeft
    if (size <= client + 1 || client === 0) {
        return null
    }
    const length = Math.max(minSize, client * client / size)
    return {length, start: offset / (size - client) * (client - length), client, size}
}

const thumbY = computed(() => thumb('y'))
const thumbX = computed(() => x ? thumb('x') : null)

function onScroll(event: Event) {
    measure()
    scrolling.value = true
    clearTimeout(scrollingTimer)
    scrollingTimer = setTimeout(() => {
        scrolling.value = false
    }, SCROLLING_HOLD)
    emit('scroll', event)
}

function scrollTo(axis: Axis, value: number) {
    content.value?.scrollTo(axis === 'y' ? {top: value} : {left: value})
}

function onThumbDown(axis: Axis, event: PointerEvent) {
    if (event.button !== 0) {
        return
    }
    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget as Element).setPointerCapture(event.pointerId)
    dragging.value = axis
    dragStart = {
        pointer: axis === 'y' ? event.clientY : event.clientX,
        scroll: axis === 'y' ? metrics.scrollTop : metrics.scrollLeft,
    }
}

function onThumbMove(axis: Axis, event: PointerEvent) {
    const bar = axis === 'y' ? thumbY.value : thumbX.value
    if (dragging.value !== axis || !bar) {
        return
    }
    const moved = (axis === 'y' ? event.clientY : event.clientX) - dragStart.pointer
    scrollTo(axis, dragStart.scroll + moved * (bar.size - bar.client) / (bar.client - bar.length))
}

function onThumbUp() {
    dragging.value = null
}

/** 点轨道：朝点击的方向翻一屏 */
function onTrackDown(axis: Axis, event: PointerEvent) {
    const bar = axis === 'y' ? thumbY.value : thumbX.value
    if (event.button !== 0 || !bar) {
        return
    }
    const rect = (event.currentTarget as Element).getBoundingClientRect()
    const position = axis === 'y' ? event.clientY - rect.top : event.clientX - rect.left
    const offset = axis === 'y' ? metrics.scrollTop : metrics.scrollLeft
    scrollTo(axis, offset + (position < bar.start ? -bar.client : bar.client))
}

onBeforeUnmount(() => clearTimeout(scrollingTimer))

defineExpose({
    scrollElement: content,
    /** 内容超出高度（可竖向滚动） */
    overflowY: computed(() => !!thumbY.value),
    /** 内容尺寸变化后（如展开折叠）手动刷新滚动条 */
    update: measure,
})

const TRACK = 'group/track absolute z-[101] opacity-0 transition-[background-color,opacity] duration-200 ease-linear hover:bg-fill group-hover/scrollbar:opacity-100'
const THUMB = 'absolute z-[102] rounded-[6px] ease-in-out group-hover/track:bg-scrollbar-hover [transition:background-color_0.2s_linear,width_0.2s,height_0.2s]'
</script>

<template>
    <div class="group/scrollbar relative flex flex-col overflow-hidden">
        <div
            ref="content"
            class="min-h-0 flex-auto"
            :class="[
                // 只竖向滚动时只拦纵向的滚动穿透，横向滚轮要能传给外层（如看板横向滚动）
                x ? 'overflow-auto overscroll-contain' : 'overflow-x-hidden overflow-y-auto overscroll-y-contain',
                !touch && '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
            ]"
            @scroll="onScroll"
        >
            <div ref="inner" :class="contentClass">
                <slot />
            </div>
        </div>
        <template v-if="!touch">
            <div
                v-if="thumbY"
                class="top-0 right-0 bottom-0 w-[15px]"
                :class="[TRACK, (scrolling || dragging === 'y') && 'opacity-100', dragging === 'y' && 'bg-fill']"
                @pointerdown="onTrackDown('y', $event)"
            >
                <div
                    class="right-[2px] group-hover/track:w-[11px]"
                    :class="[THUMB, dragging === 'y' ? 'w-[11px] bg-scrollbar-hover' : 'w-[6px] bg-scrollbar']"
                    :style="{height: `${thumbY.length}px`, transform: `translateY(${thumbY.start}px)`}"
                    @pointerdown="onThumbDown('y', $event)"
                    @pointermove="onThumbMove('y', $event)"
                    @pointerup="onThumbUp"
                    @pointercancel="onThumbUp"
                />
            </div>
            <div
                v-if="thumbX"
                class="right-0 bottom-0 left-0 h-[15px]"
                :class="[TRACK, (scrolling || dragging === 'x') && 'opacity-100', dragging === 'x' && 'bg-fill']"
                @pointerdown="onTrackDown('x', $event)"
            >
                <div
                    class="bottom-[2px] group-hover/track:h-[11px]"
                    :class="[THUMB, dragging === 'x' ? 'h-[11px] bg-scrollbar-hover' : 'h-[6px] bg-scrollbar']"
                    :style="{width: `${thumbX.length}px`, transform: `translateX(${thumbX.start}px)`}"
                    @pointerdown="onThumbDown('x', $event)"
                    @pointermove="onThumbMove('x', $event)"
                    @pointerup="onThumbUp"
                    @pointercancel="onThumbUp"
                />
            </div>
        </template>
    </div>
</template>
