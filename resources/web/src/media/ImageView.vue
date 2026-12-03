<script setup lang="ts">
/**
 * 桌面图片查看器：上一张 / 下一张（首尾循环）、缩放、适应窗口 / 原始尺寸、左右旋转、拖动
 * - 键盘：空格切换尺寸，左右键切换，上下键缩放；滚轮缩放（每帧最多一次）
 * - 图片没加载完时不响应缩放、旋转、拖动
 */
import {computed, nextTick, reactive, ref, useTemplateRef, watch} from 'vue'
import {useEventListener} from '@vueuse/core'
import {ChevronLeft, ChevronRight, RotateCcw, RotateCw, Scan, ZoomIn, ZoomOut} from 'lucide-vue-next'
import {$L} from '@/i18n'
import type {MediaItem} from '@/shell/commands'
import {DooActualSize} from './icons'

const {list, initialIndex} = defineProps<{
    list: MediaItem[]
    initialIndex: number
}>()

type Action = 'zoomOut' | 'zoomIn' | 'rotateLeft' | 'rotateRight'

const imgRef = useTemplateRef('img')
const index = ref(initialIndex)
const loading = ref(true)
const original = ref(false)
const transform = reactive({scale: 1, deg: 0, offsetX: 0, offsetY: 0, transition: false})

const single = computed(() => list.length <= 1)
const current = computed(() => list[index.value]?.src ?? '')
const imgStyle = computed(() => ({
    transform: `scale(${transform.scale}) rotate(${transform.deg}deg)`,
    transition: transform.transition ? 'transform .3s' : '',
    marginLeft: `${transform.offsetX}px`,
    marginTop: `${transform.offsetY}px`,
}))

watch(() => initialIndex, value => {
    index.value = value
})
watch(index, reset)
watch(current, () => {
    loading.value = true
    void nextTick(() => {
        if (imgRef.value?.complete && imgRef.value.naturalWidth > 0) {
            loading.value = false
        }
    })
})

function reset() {
    Object.assign(transform, {scale: 1, deg: 0, offsetX: 0, offsetY: 0, transition: false})
}

function toggleMode() {
    if (loading.value) {
        return
    }
    original.value = !original.value
    reset()
}

function prev() {
    index.value = (index.value - 1 + list.length) % list.length
}

function next() {
    index.value = (index.value + 1) % list.length
}

function act(action: Action, {rate = 0.2, transition = true} = {}) {
    if (loading.value) {
        return
    }
    switch (action) {
        case 'zoomOut':
            if (transform.scale > 0.2) {
                transform.scale = Number((transform.scale - rate).toFixed(3))
            }
            break
        case 'zoomIn':
            transform.scale = Number((transform.scale + rate).toFixed(3))
            break
        case 'rotateLeft':
            transform.deg -= 90
            break
        case 'rotateRight':
            transform.deg += 90
            break
    }
    transform.transition = transition
}

/** 每帧最多执行一次 */
function rafThrottle<T extends unknown[]>(fn: (...args: T) => void): (...args: T) => void {
    let locked = false
    return (...args) => {
        if (locked) {
            return
        }
        locked = true
        requestAnimationFrame(() => {
            fn(...args)
            locked = false
        })
    }
}

const KEYS: Record<string, () => void> = {
    ' ': toggleMode,
    'ArrowLeft': () => !single.value && prev(),
    'ArrowRight': () => !single.value && next(),
    'ArrowUp': () => act('zoomIn'),
    'ArrowDown': () => act('zoomOut'),
}

useEventListener(document, 'keydown', (event: KeyboardEvent) => {
    const handler = KEYS[event.key]
    if (handler) {
        event.preventDefault()
        event.stopPropagation()
        handler()
    }
}, {capture: true})

useEventListener(document, 'wheel', rafThrottle((event: WheelEvent) => {
    act(event.deltaY < 0 ? 'zoomIn' : 'zoomOut', {rate: 0.015, transition: false})
}))

function onMousedown(event: MouseEvent) {
    if (loading.value || event.button !== 0) {
        return
    }
    event.preventDefault()
    const {offsetX, offsetY} = transform
    const {pageX, pageY} = event
    const move = rafThrottle((ev: MouseEvent) => {
        transform.offsetX = offsetX + ev.pageX - pageX
        transform.offsetY = offsetY + ev.pageY - pageY
    })
    const stop = useEventListener(document, 'mousemove', move)
    useEventListener(document, 'mouseup', stop, {once: true})
}

function onError(event: Event) {
    loading.value = false
    ;(event.target as HTMLImageElement).alt = $L('加载失败')
}
</script>

<template>
    <div class="fixed inset-0 bg-viewer-bg backdrop-blur-[4px]">
        <template v-if="!single">
            <div class="absolute top-1/2 left-10 z-2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-viewer-control text-[24px] text-on-accent opacity-80 [@media(max-width:640px)]:hidden" @click="prev">
                <DooIcon :icon="ChevronLeft" />
            </div>
            <div class="absolute top-1/2 right-10 z-2 flex size-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full bg-viewer-control text-[24px] text-on-accent opacity-80 [@media(max-width:640px)]:hidden" @click="next">
                <DooIcon :icon="ChevronRight" />
            </div>
        </template>
        <div class="absolute bottom-[30px] left-1/2 z-2 flex h-11 w-[282px] -translate-x-1/2 items-center justify-around rounded-[22px] bg-viewer-control px-[23px] text-[23px] text-on-accent opacity-80 select-none [&>svg]:cursor-pointer">
            <DooIcon :icon="ZoomOut" @click="act('zoomOut')" />
            <DooIcon :icon="ZoomIn" @click="act('zoomIn')" />
            <span />
            <DooIcon :icon="original ? DooActualSize : Scan" @click="toggleMode" />
            <span />
            <DooIcon :icon="RotateCcw" @click="act('rotateLeft')" />
            <DooIcon :icon="RotateCw" @click="act('rotateRight')" />
        </div>
        <div class="flex size-full items-center justify-center select-none">
            <img
                ref="img"
                :key="index"
                :src="current"
                :style="imgStyle"
                :class="original ? 'max-w-none shrink-0' : 'max-h-full max-w-full'"
                @load="loading = false"
                @error="onError"
                @mousedown="onMousedown"
            >
        </div>
    </div>
</template>
