<script setup lang="ts">
/**
 * 移动端页面栈：进入新页面从右侧推入，返回时滑出，底下的页面保持挂载（保留滚动位置和状态）
 * - 跟随浏览器历史：router.push 进入，后退（按钮、Android 返回键、侧滑）返回，replace 原地替换
 * - 从左边缘跟手侧滑返回（页面用 blockSwipeBack 禁止时不响应）；iOS 浏览器自带侧滑返回，交给系统，系统手势触发的返回不再播放动画
 * - 刷新后栈里只有当前页，按 history.state.back 预先渲染上一页，侧滑时能看到它
 * - 停放（park）：出栈时符合 park 的页面不卸载，隐藏着留在原处（移动网页转到后台的应用），再进入同一地址时原样放回栈顶；
 *   不再符合 park（应用关掉了）时卸载。所有层按创建顺序渲染，DOM 位置不变（移动 iframe 会重新加载）
 * - 跳转可指定这次的动画（takeTransitionHint）：往上一级走的原地替换按返回播放，一次退多层、刷新后补回的页面可以不播放
 * - 沿用同一层的原地替换（只改参数）不打断正在播放的动画
 * - 侧滑流畅度（参考 Framework7；iOS WebKit 不会为手动设置的 2D 平移建合成层，每帧都要重绘整页，页面越复杂越卡）：
 *   栈顶下面的上一页常驻渲染，平时停在视差位置、自成合成层，被栈顶盖着；遮罩也常驻合成层。按下边缘时不改动页面结构，
 *   只把栈顶提成合成层；拖动在 touchmove 里直接移动图层，不重绘、不等下一帧；松手的动画按手指速度起步
 */
import {computed, onBeforeUnmount, onMounted, shallowRef, nextTick, useTemplateRef, watchEffect} from 'vue'
import {loadRouteLocation, useRouter, type RouteLocationNormalizedLoaded} from 'vue-router'
import {takeTransitionHint} from '@/app/navigation'
import StackLayer from './StackLayer.vue'
import {swipeBackBlocked} from '../back'
import {createEntry, navigateStack, sameRecord, type StackEntry} from './page-stack'
import {EDGE_WIDTH, SwipeTracker, hasNativeSwipeBack} from './swipe-back'

const DURATION = 400
const EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
/** 底下页面的视差位移（占宽度比例） */
const PARALLAX = 0.2
/** 上一页平时停的位置（样式里用） */
const underOffset = `${-PARALLAX * 100}%`
/** 遮罩最大不透明度 */
const SHADE_OPACITY = 0.3
/** 系统侧滑后这段时间内的历史变化视为系统手势触发，不播放动画 */
const NATIVE_GESTURE_WINDOW = 1000

const props = withDefaults(defineProps<{
    /** 原地替换时是否沿用原来那一层，见 navigateStack */
    sameLayer?: (a: RouteLocationNormalizedLoaded, b: RouteLocationNormalizedLoaded) => boolean
    /** 出栈时要停放的页面 */
    park?: (route: RouteLocationNormalizedLoaded) => boolean
}>(), {sameLayer: sameRecord, park: () => false})

defineSlots<{
    /** 每一层页面下方的内容（如底栏），占位后页面区相应变矮，随页面一起推入、滑出 */
    layer?: (props: {route: RouteLocationNormalizedLoaded}) => unknown
}>()

const router = useRouter()
const root = useTemplateRef<HTMLElement>('root')
const shade = useTemplateRef<HTMLElement>('shade')
const nativeSwipe = hasNativeSwipeBack(navigator.userAgent, navigator.maxTouchPoints, matchMedia('(display-mode: standalone)').matches)
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

const entries = shallowRef<StackEntry[]>([])
/** 正在滑出的页面（返回动画期间仍要渲染在最上面） */
const leaving = shallowRef<StackEntry | null>(null)
const layers = computed(() => leaving.value ? [...entries.value, leaving.value] : entries.value)
/** 停放着的页面 */
const parked = shallowRef<StackEntry[]>([])
/** 实际渲染的：栈里的、正在滑出的、停放着的，按创建顺序 */
const rendered = computed(() => {
    const ids = new Set(layers.value.map(entry => entry.id))
    return [...layers.value, ...parked.value.filter(entry => !ids.has(entry.id))].sort((a, b) => a.id - b.id)
})
const elements = new Map<number, HTMLElement>()

// 应用关掉了：卸载停放着的页面
watchEffect(() => {
    const kept = parked.value.filter(entry => props.park(entry.route))
    if (kept.length !== parked.value.length) {
        parked.value = kept
    }
})

/**
 * 出栈的页面符合 park 的停放起来；新的栈顶是停放着的地址时换回原来那一层（不再判断 park：切回时应用可能已不算在后台）
 */
function parkEntries(change: {entries: StackEntry[], removed: StackEntry[]}): StackEntry[] {
    const top = change.entries.at(-1)
    const restored = top && parked.value.find(entry => entry.route.fullPath === top.route.fullPath)
    parked.value = [
        ...parked.value.filter(entry => entry !== restored),
        ...change.removed.filter(entry => props.park(entry.route) && !parked.value.includes(entry)),
    ]
    if (!top || !restored) {
        return change.entries
    }
    return [...change.entries.slice(0, -1), {...restored, position: top.position, route: top.route}]
}

let animations: Animation[] = []
let tracker: SwipeTracker | null = null
/** 侧滑跟踪的那根手指（中途按下的其他手指不理会） */
let touchId = -1
/** 侧滑已经把页面移出，接下来的返回不再播放动画 */
let swipedBack = false
let edgeTouch: {x: number} | null = null
/** 按下边缘后准备好的两层（栈顶已提成合成层）和页面宽度（拖动时不再读布局） */
let prepared: SwipeTarget | null = null
let nativeGestureAt = -Infinity

function historyPosition(): number {
    const position = window.history.state?.position
    return typeof position === 'number' ? position : 0
}

function setElement(id: number, el: unknown) {
    if (el instanceof HTMLElement) {
        elements.set(id, el)
    } else {
        elements.delete(id)
    }
}

function width(): number {
    return root.value?.clientWidth || window.innerWidth
}

function finishAnimations() {
    for (const animation of animations) {
        animation.finish()
    }
    animations = []
}

/**
 * 页面切换动画：upper 是在上面移动的页面，lower 是下面做视差的页面
 * from / to 是 upper 的位移进度（0 = 盖满，1 = 移出屏幕）
 */
function transition(upper: HTMLElement, lower: HTMLElement | undefined, from: number, to: number, duration = DURATION): Promise<void> {
    const options: KeyframeAnimationOptions = {duration, easing: EASING, fill: 'forwards'}
    const list = [
        upper.animate([{transform: `translateX(${from * 100}%)`}, {transform: `translateX(${to * 100}%)`}], options),
        shade.value!.animate([{opacity: SHADE_OPACITY * (1 - from)}, {opacity: SHADE_OPACITY * (1 - to)}], options),
    ]
    if (lower) {
        list.push(lower.animate([
            {transform: `translateX(${-PARALLAX * (1 - from) * 100}%)`},
            {transform: `translateX(${-PARALLAX * (1 - to) * 100}%)`},
        ], options))
    }
    animations = list
    return Promise.all(list.map(animation => animation.finished)).then(() => {}, () => {})
}

function clearStyles(...targets: (HTMLElement | undefined)[]) {
    for (const el of targets) {
        el?.getAnimations().forEach(animation => animation.cancel())
        el?.style.removeProperty('transform')
        el?.style.removeProperty('will-change')
    }
    shade.value?.getAnimations().forEach(animation => animation.cancel())
    shade.value?.style.removeProperty('opacity')
    resyncScrollers(targets)
}

/**
 * iOS WebKit：滚动容器的祖先做过 transform 动画后，原生滚动条停在动画中的位置（推入后跑到屏幕左边）。
 * 让层里的滚动容器停两帧 overflow: hidden，WebKit 重建原生滚动视图，滚动条回到右边；滚动位置不变
 */
function resyncScrollers(targets: (HTMLElement | undefined)[]) {
    const layers = targets.filter((el): el is HTMLElement => !!el)
    layers.forEach(el => el.classList.add('stack-resync'))
    requestAnimationFrame(() => requestAnimationFrame(() => {
        layers.forEach(el => el.classList.remove('stack-resync'))
    }))
}

function shouldAnimate(): boolean {
    return !reducedMotion.matches && performance.now() - nativeGestureAt > NATIVE_GESTURE_WINDOW
}

async function animatePush(top: StackEntry, below: StackEntry | undefined) {
    if (!below || !shouldAnimate()) {
        return
    }
    await nextTick()
    const upper = elements.get(top.id), lower = elements.get(below.id)
    if (upper) {
        await transition(upper, lower, 1, 0)
        clearStyles(upper, lower)
    }
}

async function animatePop(top: StackEntry, removed: StackEntry | undefined, animate = true) {
    if (!removed || swipedBack || !animate || !shouldAnimate()) {
        swipedBack = false
        clearStyles(...elements.values())
        return
    }
    leaving.value = removed
    await nextTick()
    const upper = elements.get(removed.id), lower = elements.get(top.id)
    if (upper) {
        await transition(upper, lower, 0, 1)
        clearStyles(upper, lower)
    }
    if (leaving.value === removed) {
        leaving.value = null
    }
}

function apply(route: RouteLocationNormalizedLoaded) {
    const change = navigateStack(entries.value, historyPosition(), route, props.sameLayer)
    // 沿用同一层的原地替换（如页面补上地址参数）不打断正在播放的动画
    if ((change.action === 'replace' || change.action === 'none') && change.removed.length === 0) {
        entries.value = change.entries
        void ensureUnderlay()
        return
    }
    finishAnimations()
    leaving.value = null
    change.entries = parkEntries(change)
    entries.value = change.entries
    const top = change.entries.at(-1)!
    const hint = takeTransitionHint(route.fullPath)
    if (change.action === 'push' && hint !== 'none') {
        void animatePush(top, change.entries.at(-2))
    } else if (change.action === 'pop') {
        void animatePop(top, change.removed.at(-1), hint !== 'none')
    } else if (change.action === 'replace' && hint === 'back') {
        void animatePop(top, change.removed.at(-1))
    }
    void ensureUnderlay()
}

/** 栈里没有上一页时（刷新、从链接直接打开）按 history.state.back 补出来 */
async function ensureUnderlay() {
    const top = entries.value.at(-1)
    const back = window.history.state?.back
    if (!top || typeof back !== 'string' || entries.value.at(-2)?.position === top.position - 1) {
        return
    }
    const resolved = router.resolve(back)
    // 只补同一个外壳下的页面
    if (resolved.matched[0] !== top.route.matched[0] || resolved.matched.length < 2) {
        return
    }
    const route = await loadRouteLocation(resolved)
    if (entries.value.at(-1) !== top) {
        return
    }
    entries.value = [...entries.value.filter(entry => entry.position < top.position - 1), createEntry(top.position - 1, route), top]
}

/** 栈顶下面的上一页常驻渲染、停在视差位置（被栈顶盖着，切换和侧滑时直接露出来），更下面的和停放着的跳过渲染 */
function layerClass(entry: StackEntry): string | undefined {
    if (entry === entries.value.at(-1) || entry === leaving.value) {
        return undefined
    }
    return entry === entries.value.at(-2) ? 'stack-under' : 'stack-hidden'
}

/** 层级按在栈里的位置；停放着的垫在最下面 */
function layerZIndex(entry: StackEntry): number {
    const index = layers.value.indexOf(entry)
    return index < 0 ? 0 : index * 2 + 2
}

interface SwipeTarget {
    upper: HTMLElement
    lower: HTMLElement
    width: number
}

/** 侧滑时拖动的两层：栈顶和上一页（上一页的 history 位置必须正好是 -1，router.back 才会回到它） */
function swipeLayers(): SwipeTarget | null {
    const top = entries.value.at(-1), below = entries.value.at(-2)
    if (!top || !below || below.position !== top.position - 1 || leaving.value) {
        return null
    }
    const upper = elements.get(top.id), lower = elements.get(below.id)
    return upper && lower ? {upper, lower, width: width()} : null
}

/**
 * 按下边缘：栈顶提成合成层（上一页和遮罩平时就是）
 * 栈顶不常驻合成层：will-change: transform 会让页面里 position: fixed 的元素改以页面为参照
 */
function prepareSwipe(): boolean {
    prepared = swipeLayers()
    prepared?.upper.style.setProperty('will-change', 'transform')
    return !!prepared
}

/**
 * 没有开始侧滑就松手或放弃（如从边缘起手上下滚动）：撤掉准备
 * 栈顶没动过，不走 clearStyles 的滚动条修正，免得停两帧 overflow 掐断正在进行的滚动
 */
function releaseSwipe() {
    prepared?.upper.style.removeProperty('will-change')
    prepared = null
}

/** 侧滑跟踪的那根手指在这次事件里的触点 */
function trackedTouch(list: TouchList): Touch | undefined {
    return Array.from(list).find(touch => touch.identifier === touchId)
}

function onTouchStart(event: TouchEvent) {
    if (tracker && trackedTouch(event.touches)) {
        return
    }
    releaseSwipe()
    tracker = null
    edgeTouch = null
    const touch = event.touches[0]
    if (event.touches.length !== 1 || touch.clientX > EDGE_WIDTH || animations.some(animation => animation.playState === 'running') || swipeBackBlocked()) {
        return
    }
    if (nativeSwipe) {
        edgeTouch = {x: touch.clientX}
        return
    }
    if (prepareSwipe()) {
        touchId = touch.identifier
        tracker = new SwipeTracker(touch.clientX, touch.clientY, event.timeStamp)
    }
}

/** 按最新的位移移动两层和遮罩 */
function render(tracker: SwipeTracker, prepared: SwipeTarget) {
    const offset = tracker.offset
    const progress = Math.min(1, offset / prepared.width)
    prepared.upper.style.transform = `translate3d(${offset}px, 0, 0)`
    prepared.lower.style.transform = `translate3d(${-PARALLAX * (1 - progress) * 100}%, 0, 0)`
    shade.value!.style.opacity = String(SHADE_OPACITY * (1 - progress))
}

function onTouchMove(event: TouchEvent) {
    const touch = event.touches[0]
    if (edgeTouch && touch.clientX - edgeTouch.x > 30) {
        nativeGestureAt = performance.now()
    }
    if (!tracker || !prepared) {
        return
    }
    // 侧滑中其他手指的移动也拦下，免得页面跟着滚动或缩放
    if (tracker.state === 'active') {
        event.preventDefault()
    }
    const moved = trackedTouch(event.changedTouches)
    if (!moved) {
        return
    }
    const state = tracker.move(moved.clientX, moved.clientY, event.timeStamp)
    if (state === 'cancelled') {
        tracker = null
        releaseSwipe()
        return
    }
    if (state === 'active') {
        event.preventDefault()
        render(tracker, prepared)
    }
}

/**
 * 松手动画时长：手指朝目标方向移动时，让动画起步速度接上手指速度（缓动曲线起点斜率约 2.25），否则按剩余距离
 */
function settleDuration(remaining: number, speed: number, ratio: number): number {
    const duration = speed > 0.1 ? 2.25 * remaining / speed : DURATION * ratio
    return Math.min(DURATION, Math.max(150, duration))
}

async function onTouchEnd(event: TouchEvent) {
    if (edgeTouch && event.type === 'touchcancel') {
        nativeGestureAt = performance.now()
    }
    edgeTouch = null
    if (tracker && !trackedTouch(event.changedTouches)) {
        return
    }
    const current = tracker
    const target = prepared
    tracker = null
    // 拖动期间栈变了（如路由被别处改掉）就不再继续
    if (current?.state !== 'active' || !target || swipeLayers()?.upper !== target.upper) {
        if (current?.state === 'active' && target) {
            clearStyles(target.upper, target.lower)
        }
        releaseSwipe()
        return
    }
    prepared = null
    const w = target.width
    const from = Math.min(1, current.offset / w)
    const complete = event.type === 'touchend' && current.shouldComplete(w)
    const to = complete ? 1 : 0
    const speed = current.velocity().x * (complete ? 1 : -1)
    const duration = settleDuration(Math.abs(to - from) * w, speed, Math.abs(to - from))
    target.upper.style.removeProperty('transform')
    target.lower.style.removeProperty('transform')
    shade.value!.style.removeProperty('opacity')
    await transition(target.upper, target.lower, from, to, duration)
    if (complete) {
        // 动画停在移出状态（fill: forwards），等路由返回后随出栈一起移除
        swipedBack = true
        router.back()
    } else {
        clearStyles(target.upper, target.lower)
    }
}

const removeAfterEach = router.afterEach((_to, _from, failure) => {
    if (!failure) {
        apply(router.currentRoute.value)
    } else if (swipedBack) {
        // 侧滑已经把页面移出，返回却被拦下（如后台应用满了）：页面放回原处
        swipedBack = false
        clearStyles(...elements.values())
    }
})

entries.value = [createEntry(historyPosition(), router.currentRoute.value)]
void ensureUnderlay()

onMounted(() => {
    const el = root.value!
    el.addEventListener('touchstart', onTouchStart, {passive: true})
    el.addEventListener('touchmove', onTouchMove, {passive: false})
    el.addEventListener('touchend', onTouchEnd)
    el.addEventListener('touchcancel', onTouchEnd)
})

onBeforeUnmount(() => {
    removeAfterEach()
    finishAnimations()
})
</script>

<template>
    <div ref="root" class="fixed inset-0 overflow-hidden bg-bg">
        <div
            v-for="entry in rendered"
            :key="entry.id"
            :ref="el => setElement(entry.id, el)"
            class="absolute inset-0 flex flex-col overflow-hidden bg-surface"
            :class="layerClass(entry)"
            :style="{zIndex: layerZIndex(entry)}"
        >
            <div class="relative min-h-0 flex-1">
                <StackLayer :route="entry.route" />
            </div>
            <slot name="layer" :route="entry.route" />
        </div>
        <div ref="shade" class="pointer-events-none absolute inset-0 bg-mask opacity-0 will-change-[opacity]" :style="{zIndex: layers.length * 2 - 1}" />
    </div>
</template>

<style scoped>
/* 不在显示的页面保持挂载但不渲染，滚动位置和状态都保留 */
.stack-hidden {
    visibility: hidden;
    content-visibility: hidden;
}

/* 栈顶下面的上一页：常驻渲染，停在视差位置 */
.stack-under {
    transform: translate3d(v-bind(underOffset), 0, 0);
    will-change: transform;
    pointer-events: none;
}

/* 见 resyncScrollers：只动滚动容器（Tailwind 的 overflow 滚动类），其余元素改 overflow 会影响布局 */
.stack-resync :deep(:is(.overflow-auto, .overflow-y-auto, .overflow-scroll, .overflow-y-scroll)) {
    overflow: hidden !important;
}
</style>
