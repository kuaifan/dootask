<script setup lang="ts">
/**
 * 滚动后出现的小标题条：固定在顶部（含状态栏占位），target 完全滑出状态栏下沿（或被小标题条完全盖住）时出现
 * - 用 fixed：页面栈每层都铺满屏幕，转场时层上有 transform，fixed 相对层定位，位置不变
 * - 背景、文字透明度按滚动距离算，不按时间渐变：快速滚动一帧越过渐变区时不会透出滚过的内容
 * - 点击回到顶部
 * - divider：底部分割线，默认显示；消息、通讯录页关掉（下面的吸顶导航、分组标题自带分割线）
 * - 放在页面滚动容器里（监听最近的可滚动祖先），高度为 0 不占位
 */
import {nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, useTemplateRef} from 'vue'

/** 到达分界线前，背景（含分割线）提前多少像素开始渐显 */
const BAR_FADE_DISTANCE = 24
/** 越过分界线后，文字再滚动多少像素完全显示 */
const TITLE_FADE_DISTANCE = 20
/** 页面划入、首屏数据渲染期间位置会变，过一会儿再校准一次 */
const SETTLE_DELAY = 400

const {title, target, coverTarget = false, divider = true} = defineProps<{
    title: string
    /** 被观察的元素 */
    target: () => Element | null | undefined
    /** 被小标题条完全盖住即出现，而不是滑出滚动容器顶部 */
    coverTarget?: boolean
    /** 底部分割线，默认显示 */
    divider?: boolean
}>()

const root = useTemplateRef<HTMLElement>('root')
const bar = useTemplateRef<HTMLElement>('bar')
const visible = ref(false)
const barOpacity = ref(0)
const titleOpacity = ref(0)

let scroller: HTMLElement | null = null
let frame = 0
let settleTimer: ReturnType<typeof setTimeout> | undefined

function scrollParent(el: HTMLElement | null): HTMLElement | null {
    let node = el?.parentElement ?? null
    while (node && node !== document.body) {
        const {overflowY} = getComputedStyle(node)
        if (overflowY === 'auto' || overflowY === 'scroll') {
            return node
        }
        node = node.parentElement
    }
    return null
}

function update() {
    const rect = target()?.getBoundingClientRect()
    // 页面被隐藏时尺寸为 0，不显示
    if (!rect || !scroller || !bar.value || rect.height === 0) {
        visible.value = false
        barOpacity.value = 0
        titleOpacity.value = 0
        return
    }
    const barRect = bar.value.getBoundingClientRect()
    const line = coverTarget ? barRect.bottom : barRect.top
    const distance = line - rect.bottom
    const clamp = (value: number) => Math.min(Math.max(value, 0), 1)
    visible.value = distance >= 0
    barOpacity.value = clamp((distance + BAR_FADE_DISTANCE) / BAR_FADE_DISTANCE)
    titleOpacity.value = clamp(distance / TITLE_FADE_DISTANCE)
}

function onScroll() {
    if (!frame) {
        frame = requestAnimationFrame(() => {
            frame = 0
            update()
        })
    }
}

function bind() {
    unbind()
    scroller = scrollParent(root.value)
    scroller?.addEventListener('scroll', onScroll, {passive: true})
    void nextTick(update)
    settleTimer = setTimeout(update, SETTLE_DELAY)
}

function unbind() {
    scroller?.removeEventListener('scroll', onScroll)
    scroller = null
    clearTimeout(settleTimer)
    cancelAnimationFrame(frame)
    frame = 0
}

function scrollTop() {
    scroller?.scrollTo({top: 0, behavior: 'smooth'})
}

onMounted(bind)
onActivated(bind)
onDeactivated(unbind)
onBeforeUnmount(unbind)

defineExpose({
    /** 滚动位置被直接改写、内容整体切换后立即同步 */
    sync: update,
})
</script>

<template>
    <div ref="root" class="fixed inset-x-0 top-0 z-10 h-0">
        <!-- 状态栏占位始终不透明，滚上去的内容不会露在状态栏下 -->
        <div class="absolute inset-x-0 top-0 h-(--safe-top) bg-(--mobile-header-bg,var(--color-surface))" />
        <div
            ref="bar"
            class="absolute inset-x-0 top-(--safe-top) h-11 bg-(--mobile-header-bg,var(--color-surface)) px-16 text-center text-[16px] leading-11 font-medium text-text"
            :class="[visible ? 'pointer-events-auto' : 'pointer-events-none', divider && 'after:absolute after:inset-x-0 after:bottom-0 after:h-px after:origin-bottom after:scale-y-50 after:bg-fill-pressed']"
            :style="{opacity: barOpacity}"
            @click="scrollTop"
        >
            <span class="block truncate" :style="{opacity: titleOpacity}">{{ title }}</span>
        </div>
    </div>
</template>
