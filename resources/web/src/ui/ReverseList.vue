<script lang="ts">
export interface ReverseListExpose {
    /** 是否停在最新处 */
    readonly atBottom: boolean
    scrollToBottom(smooth?: boolean): void
    scrollToKey(key: string | number, block?: ScrollLogicalPosition): boolean
}
</script>

<script setup lang="ts" generic="T">
/**
 * 反序列表（消息列表）：滚动起点在底部，一打开就是最新内容，不用加载完再滚到底
 * - 滚动容器 column-reverse，里面只包一层，条目按时间正序排列（DOM 顺序正常，选中、焦点、读屏、Ctrl+F 都不受影响）
 * - 停在底部时新内容自动贴底；停在中间时，上方加载历史、下方追加新条目、图片加载撑高都保持画面不动（按锚点补偿）
 * - 不做虚拟化：条目用 content-visibility: auto 跳过屏幕外渲染，渲染多少条由调用方控制（只保留当前窗口附近的数据）
 */
import {computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from 'vue'

type Key = string | number

const props = withDefaults(defineProps<{
    /** 按时间正序 */
    items: T[]
    itemKey: (item: T) => Key
    /** 上方还有更早的条目 */
    hasOlder?: boolean
    /** 下方还有更新的条目（当前窗口不在最新处） */
    hasNewer?: boolean
    /** 离底部超过这么多像素算"离开底部"（overlay 的 away，用来显示回到底部按钮） */
    awayDistance?: number
}>(), {hasOlder: false, hasNewer: false, awayDistance: 500})

const emit = defineEmits<{
    loadOlder: []
    loadNewer: []
}>()

defineSlots<{
    default(props: {item: T, index: number}): unknown
    /** 列表顶部（加载历史的提示） */
    top?(): unknown
    /** 列表底部（加载更新内容的提示） */
    bottom?(): unknown
    /** 浮在列表上（"有新消息"按钮） */
    overlay?(props: {atBottom: boolean, away: boolean, newCount: number, scrollToBottom: () => void}): unknown
}>()

/** 距离顶部 / 底部不到一屏时触发加载 */
const LOAD_SCREENS = 1
/** 距底部这么多像素内算在底部 */
const BOTTOM_TOLERANCE = 2
/** 平滑滚到底部：超过这么多屏先跳近再滚；每帧剩余距离乘以这个系数 */
const SMOOTH_MAX_SCREENS = 2
const SMOOTH_FACTOR = 0.75

const scroller = useTemplateRef<HTMLElement>('scroller')
const list = useTemplateRef<HTMLElement>('list')
const atBottom = ref(true)
const away = ref(false)
/** 停在中间时下方新增的条目数 */
const newCount = ref(0)
const keys = computed(() => props.items.map(props.itemKey))
const elements = new Map<Key, HTMLElement>()
/** 从 DOM 反查 key：数据变化前（flush: 'pre'）props 已是新值、DOM 还是旧的，不能按下标对应 */
const elementKeys = new WeakMap<Element, Key>()

/** 锚点：画面里最靠下的条目，以及它的底边到容器底边的距离 */
let anchor: {key: Key, offset: number} | null = null
let frame = 0
let alignFrame = 0
let bottomFrame = 0
/** 正在平滑滚到底部：途中不记锚点，否则补偿会打断滚动 */
let toBottom = false
/** scrollToKey 定位的条目：用户动手滚动之前一直以它为锚点 */
let pinnedKey: Key | null = null
let requested: {older: boolean, newer: boolean} = {older: false, newer: false}
const observer = shallowRef<ResizeObserver>()

function setElement(key: Key, el: unknown) {
    if (el instanceof HTMLElement) {
        elements.set(key, el)
        elementKeys.set(el, key)
    } else {
        elements.delete(key)
    }
}

/** column-reverse 下 scrollTop 在底部为 0，往上为负 */
function distanceToBottom(): number {
    return -scroller.value!.scrollTop
}

function distanceToTop(): number {
    const el = scroller.value!
    return el.scrollHeight - el.clientHeight + el.scrollTop
}

/** 二分查找画面里最靠下的条目（顶边在容器底边之上的最后一个） */
function bottomVisibleElement(): HTMLElement | null {
    const children = list.value!.children
    const limit = scroller.value!.getBoundingClientRect().bottom
    let low = 0, high = children.length - 1, found: Element | null = null
    while (low <= high) {
        const mid = (low + high) >> 1
        if (children[mid].getBoundingClientRect().top < limit) {
            found = children[mid]
            low = mid + 1
        } else {
            high = mid - 1
        }
    }
    return found as HTMLElement | null
}

function offsetOf(el: HTMLElement): number {
    return el.getBoundingClientRect().bottom - scroller.value!.getBoundingClientRect().bottom
}

function captureAnchor() {
    // 贴底时不需要锚点：column-reverse 本身就贴底；窗口不在最新处时下方还会追加，必须用锚点
    if (toBottom || (distanceToBottom() <= BOTTOM_TOLERANCE && !props.hasNewer)) {
        anchor = null
        return
    }
    const pinned = pinnedKey === null ? undefined : elements.get(pinnedKey)
    const el = pinned ?? bottomVisibleElement()
    const key = el ? elementKeys.get(el) : undefined
    anchor = el && key !== undefined ? {key, offset: offsetOf(el)} : null
}

function restoreAnchor() {
    const el = anchor && elements.get(anchor.key)
    if (!anchor || !el) {
        return
    }
    const delta = offsetOf(el) - anchor.offset
    if (Math.abs(delta) > 0.5) {
        scroller.value!.scrollTop += delta
    }
}

function updateState() {
    const bottom = distanceToBottom() <= BOTTOM_TOLERANCE && !props.hasNewer
    atBottom.value = bottom
    away.value = props.hasNewer || distanceToBottom() > props.awayDistance
    if (bottom) {
        newCount.value = 0
    }
    const screen = scroller.value!.clientHeight * LOAD_SCREENS
    if (props.hasOlder && !requested.older && distanceToTop() < screen) {
        requested.older = true
        emit('loadOlder')
    }
    if (props.hasNewer && !requested.newer && distanceToBottom() < screen) {
        requested.newer = true
        emit('loadNewer')
    }
}

function onScroll() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
        captureAnchor()
        updateState()
    })
}

// 数据变化前记下锚点，DOM 更新后补偿
// 卸载过程中数据也可能变化，此时容器已经不在了
watch(keys, () => {
    if (scroller.value) {
        captureAnchor()
    }
}, {flush: 'pre'})
watch(keys, (next, prev) => {
    restoreAnchor()
    const last = prev.at(-1)
    const lastIndex = last === undefined ? -1 : next.lastIndexOf(last)
    if (!atBottom.value && lastIndex >= 0 && !props.hasNewer) {
        newCount.value += next.length - 1 - lastIndex
    }
    requested = {older: false, newer: false}
    updateState()
}, {flush: 'post'})

watch(() => [props.hasOlder, props.hasNewer], () => {
    requested = {older: false, newer: false}
    updateState()
}, {flush: 'post'})

/**
 * 滚到底部。平滑滚动自己逐帧逼近 0（底部），不用浏览器的 smooth：
 * 滚动途中内容高度变化（条目首次渲染、图片加载）时，浏览器对 column-reverse 容器会算错目标
 */
function scrollToBottom(smooth = false) {
    anchor = null
    pinnedKey = null
    cancelAnimationFrame(bottomFrame)
    const el = scroller.value!
    if (!smooth) {
        toBottom = false
        el.scrollTop = 0
        return
    }
    toBottom = true
    const limit = el.clientHeight * SMOOTH_MAX_SCREENS
    if (-el.scrollTop > limit) {
        el.scrollTop = -limit
    }
    const step = () => {
        if (!toBottom) {
            return
        }
        el.scrollTop = Math.abs(el.scrollTop) < 4 ? 0 : el.scrollTop * SMOOTH_FACTOR
        if (el.scrollTop !== 0) {
            bottomFrame = requestAnimationFrame(step)
        }
    }
    bottomFrame = requestAnimationFrame(step)
}

/** 用户自己滚动时取消"正在滚到底部"和定位锚点 */
function onUserScroll() {
    toBottom = false
    pinnedKey = null
}

/**
 * 滚动到指定条目并以它为锚点（之后上下内容变化它都保持在原位）
 * 屏幕外条目按估算高度占位，滚过去渲染出真实高度后位置会偏，下一帧再对齐一次
 */
function scrollToKey(key: Key, block: ScrollLogicalPosition = 'center'): boolean {
    const el = elements.get(key)
    if (!el) {
        return false
    }
    toBottom = false
    pinnedKey = key
    const align = () => {
        el.scrollIntoView({block})
        anchor = {key, offset: offsetOf(el)}
    }
    align()
    cancelAnimationFrame(alignFrame)
    alignFrame = requestAnimationFrame(() => {
        if (el.isConnected) {
            align()
        }
        updateState()
    })
    return true
}

onMounted(() => {
    // 内容高度变化（图片加载、条目展开、屏幕外条目首次渲染）后补偿
    observer.value = new ResizeObserver(() => restoreAnchor())
    observer.value.observe(list.value!)
    updateState()
})

onBeforeUnmount(() => {
    observer.value?.disconnect()
    cancelAnimationFrame(frame)
    cancelAnimationFrame(alignFrame)
    cancelAnimationFrame(bottomFrame)
})

defineExpose({scrollToBottom, scrollToKey, atBottom})
</script>

<template>
    <!-- 外层 flex：父级没有固定高度、只限 max-height 时滚动区也能收在限高里 -->
    <div class="relative flex min-h-0 flex-col">
        <div ref="scroller" class="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain [overflow-anchor:none]" @scroll.passive="onScroll" @wheel.passive="onUserScroll" @touchstart.passive="onUserScroll" @keydown="onUserScroll" @mousedown="onUserScroll">
            <div class="mb-auto">
                <slot name="top" />
                <div ref="list">
                    <div
                        v-for="(item, index) in items"
                        :key="keys[index]"
                        :ref="el => setElement(keys[index], el)"
                        class="[contain-intrinsic-size:auto_64px] [content-visibility:auto]"
                    >
                        <slot :item="item" :index="index" />
                    </div>
                </div>
                <slot name="bottom" />
            </div>
        </div>
        <slot name="overlay" :at-bottom="atBottom" :away="away" :new-count="newCount" :scroll-to-bottom="() => scrollToBottom(true)" />
    </div>
</template>
