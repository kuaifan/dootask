<script setup lang="ts">
/**
 * AI 助手浮动按钮（全局入口）：点一下打开浮窗对话（ai.open），盖在所有浮层之上
 * - 可拖动，位置按离最近的左右、上下边记（窗口缩放后仍贴着原来的角），存 IDB
 * - 贴边收起成竖条：鼠标拖到离边 12px 内松手、或手机上停 5 秒后收起；鼠标移上去展开，点竖条直接打开
 * - 触屏：拖动时展开跟手，最少留三分之一在屏幕里；松手时离边不到 12px 收成竖条，否则贴到离边 12px；点竖条只展开
 * - 拖动中只改外层的 transform（只走合成，不重排、不重画阴影），松手时才换算成位置写回
 * - 和 AI 助手的私聊有未读（浮窗里问的回复好了、别的终端问的）时右上角显示红点，收起成竖条时也显示
 */
import {computed, nextTick, onMounted, onScopeDispose, ref, useTemplateRef} from 'vue'
import {useEventListener, useWindowSize} from '@vueuse/core'
import {Sparkles} from 'lucide-vue-next'
import {useDialogStore} from '@/dialog/store'
import {isAssistantDialog} from '@/dialog/rules'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {idbGet, idbSet} from '@/storage/idb'
import DooIcon from '@/ui/DooIcon.vue'
import {aboveLayers, onLayerPush} from '@/ui/layer/stack'
import {useNarrow} from '@/ui/viewport'
import {setFloatAnchor} from './float-anchor'

interface FloatPosition {
    /** 离左 / 右边的距离 */
    x: number
    /** 离上 / 下边的距离 */
    y: number
    fromRight: boolean
    fromBottom: boolean
    collapsed: boolean
}

declare module '@/storage/idb' {
    interface IdbSchema {
        'aiAssistant.floatButtonPosition': FloatPosition
    }
}

const SIZE = 44
const BAR_HEIGHT = 48
const MARGIN = 12
const CLICK_DISTANCE = 5
const CLICK_DURATION = 500
const COLLAPSE_DELAY = 1000
const COLLAPSE_DELAY_NARROW = 5000

const narrow = useNarrow()
const dialogStore = useDialogStore()
const unread = computed(() => (dialogStore.dialogs.find(isAssistantDialog)?.unread ?? 0) > 0)
const {width, height} = useWindowSize()
const wrapper = useTemplateRef<HTMLElement>('wrapper')
const button = useTemplateRef<HTMLElement>('button')

const position = ref<FloatPosition | null>(null)
const dragging = ref(false)
const zIndex = ref(aboveLayers())
let drag: {
    pointerType: string
    time: number
    startX: number
    startY: number
    offsetX: number
    offsetY: number
    startCollapsed: boolean
    /** transform 的起点：按钮展开时的左上角（来自 position，不含 transform） */
    base: {left: number, top: number} | null
    /** 拖到的按钮左上角 */
    last: {left: number, top: number} | null
} | null = null
let collapseTimer: ReturnType<typeof setTimeout> | undefined

onScopeDispose(onLayerPush(() => {
    zIndex.value = aboveLayers()
}))

const wrapperStyle = computed(() => {
    const pos = position.value!
    const wrapperWidth = SIZE + pos.x
    const wrapperHeight = pos.collapsed ? BAR_HEIGHT : SIZE
    const centerY = pos.fromBottom ? height.value - SIZE / 2 - pos.y : pos.y + SIZE / 2
    return {
        zIndex: zIndex.value,
        left: `${pos.fromRight ? width.value - wrapperWidth : 0}px`,
        top: `${centerY - wrapperHeight / 2}px`,
        width: `${wrapperWidth}px`,
        height: `${wrapperHeight}px`,
    }
})

const buttonStyle = computed(() => {
    const pos = position.value!
    return pos.collapsed ? undefined : {transform: `translateX(${pos.fromRight ? -pos.x : pos.x}px)`}
})

setFloatAnchor(() => {
    const pos = position.value
    if (!pos) {
        return null
    }
    const offset = pos.collapsed ? 6 : pos.x + SIZE / 2
    return {
        x: pos.fromRight ? width.value - offset : offset,
        y: pos.fromBottom ? height.value - SIZE / 2 - pos.y : pos.y + SIZE / 2,
    }
})
onScopeDispose(() => setFloatAnchor(null))

function save() {
    if (position.value) {
        void idbSet('aiAssistant.floatButtonPosition', {...position.value})
    }
}

/** 位置限制在离边 12px 以内（加载和窗口变化时） */
function clampToView() {
    const pos = position.value
    if (pos) {
        pos.x = Math.max(MARGIN, Math.min(pos.x, width.value - SIZE - MARGIN))
        pos.y = Math.max(MARGIN, Math.min(pos.y, height.value - SIZE - MARGIN))
    }
}

function clearCollapse() {
    clearTimeout(collapseTimer)
}

/** 贴边（手机上总是）时延迟收起 */
function scheduleCollapse() {
    clearCollapse()
    if (!position.value || (!narrow.value && position.value.x > MARGIN)) {
        return
    }
    collapseTimer = setTimeout(() => {
        position.value!.collapsed = true
        save()
    }, narrow.value ? COLLAPSE_DELAY_NARROW : COLLAPSE_DELAY)
}

onScopeDispose(clearCollapse)

onMounted(async () => {
    const saved = await idbGet('aiAssistant.floatButtonPosition').catch(() => undefined)
    position.value = saved && typeof saved.x === 'number' && typeof saved.y === 'number'
        ? {...saved, collapsed: !!saved.collapsed}
        : narrow.value
            ? {x: MARGIN, y: Math.max(Math.round(height.value / 4), 100), fromRight: true, fromBottom: true, collapsed: false}
            : {x: 24, y: 168, fromRight: true, fromBottom: true, collapsed: false}
    clampToView()
    scheduleCollapse()
})

useEventListener(window, 'resize', clampToView)

function open() {
    runCommand('ai.open')
}

/** 按钮左上角坐标 → 离哪两条边多远（按所在半边） */
function moveTo(left: number, top: number) {
    const pos = position.value!
    const fromRight = left + SIZE / 2 >= width.value / 2
    const fromBottom = top + SIZE / 2 >= height.value / 2
    pos.x = fromRight ? width.value - SIZE - left : left
    pos.y = fromBottom ? height.value - SIZE - top : top
    pos.fromRight = fromRight
    pos.fromBottom = fromBottom
}

function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || !position.value || !button.value) {
        return
    }
    clearCollapse()
    const touch = event.pointerType !== 'mouse'
    if (!touch && position.value.collapsed) {
        open()
        return
    }
    const rect = button.value.getBoundingClientRect()
    drag = {
        pointerType: event.pointerType,
        time: Date.now(),
        startX: event.clientX,
        startY: event.clientY,
        offsetX: event.clientX - rect.left,
        offsetY: event.clientY - rect.top,
        startCollapsed: position.value.collapsed,
        base: null,
        last: null,
    }
    dragging.value = true
    button.value.setPointerCapture(event.pointerId)
}

function onPointerMove(event: PointerEvent) {
    const pos = position.value
    if (!drag || !pos || !wrapper.value) {
        return
    }
    if (!drag.base) {
        // 第一次移动：触屏从竖条展开，起点按展开后的按钮算
        if (drag.pointerType !== 'mouse') {
            pos.collapsed = false
        }
        drag.base = {
            left: pos.fromRight ? width.value - SIZE - pos.x : pos.x,
            top: pos.fromBottom ? height.value - SIZE - pos.y : pos.y,
        }
    }
    let left = event.clientX - drag.offsetX
    let top = event.clientY - drag.offsetY
    if (drag.pointerType === 'mouse') {
        left = Math.max(MARGIN, Math.min(left, width.value - SIZE - MARGIN))
        top = Math.max(MARGIN, Math.min(top, height.value - SIZE - MARGIN))
    } else {
        // 至少留三分之一在屏幕里
        const visible = SIZE / 3
        left = Math.max(visible - SIZE, Math.min(left, width.value - visible))
        top = Math.max(visible - SIZE, Math.min(top, height.value - visible))
    }
    drag.last = {left, top}
    wrapper.value.style.transform = `translate3d(${left - drag.base.left}px, ${top - drag.base.top}px, 0)`
}

async function onPointerUp(event: PointerEvent | MouseEvent) {
    const current = drag
    const pos = position.value
    if (!current || !pos) {
        return
    }
    drag = null
    const isClick = Math.abs(event.clientX - current.startX) + Math.abs(event.clientY - current.startY) < CLICK_DISTANCE && Date.now() - current.time < CLICK_DURATION
    if (current.last) {
        // 拖到的位置写回 position、去掉 transform，在不过渡时先算一次样式（读 offsetWidth），之后的贴边才从这里缓动
        moveTo(current.last.left, current.last.top)
        await nextTick()
        if (wrapper.value) {
            wrapper.value.style.transform = ''
            void wrapper.value.offsetWidth
        }
    }
    dragging.value = false

    if (current.pointerType === 'mouse') {
        if (isClick) {
            open()
        }
    } else if (isClick) {
        if (current.startCollapsed) {
            pos.collapsed = false
            pos.x = MARGIN
        } else {
            open()
        }
    } else if (pos.x < MARGIN) {
        pos.collapsed = true
    } else {
        pos.x = MARGIN
    }
    save()
    if (!pos.collapsed) {
        scheduleCollapse()
    }
}

function onPointerEnter(event: PointerEvent) {
    if (event.pointerType !== 'mouse' || !position.value) {
        return
    }
    clearCollapse()
    if (position.value.collapsed) {
        position.value.collapsed = false
        save()
    }
}

function onPointerLeave(event: PointerEvent) {
    if (event.pointerType === 'mouse' && !dragging.value) {
        scheduleCollapse()
    }
}
</script>

<template>
    <div
        v-if="position"
        ref="wrapper"
        data-ai-assistant-ui="true"
        class="pointer-events-auto fixed flex items-center"
        :class="[position.fromRight ? 'justify-end' : 'justify-start', dragging ? 'ai-float-dragging' : 'ai-float-snap']"
        :style="wrapperStyle"
        @pointerenter="onPointerEnter"
        @pointerleave="onPointerLeave"
    >
        <div
            ref="button"
            class="ai-float-button relative flex shrink-0 cursor-pointer touch-none items-center justify-center bg-primary text-on-accent shadow-lg shadow-primary/40 select-none"
            :class="position.collapsed
                ? ['h-12 w-3', position.fromRight ? 'rounded-l-md' : 'rounded-r-md']
                : 'size-11 rounded-full hover:shadow-xl hover:shadow-primary/50'"
            :style="buttonStyle"
            role="button"
            :aria-label="$L('AI 助手')"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @contextmenu="onPointerUp"
        >
            <DooIcon v-if="!position.collapsed" :icon="Sparkles" class="text-[20px]" />
            <span
                v-if="unread"
                class="absolute size-2.5 rounded-full bg-danger ring-2 ring-surface"
                :class="position.collapsed ? ['-top-1', position.fromRight ? '-left-1' : '-right-1'] : 'top-0 right-0'"
            />
        </div>
    </div>
</template>

<style scoped>
/* 松手、收起、展开时缓动到位；拖动中跟手不过渡 */
.ai-float-snap {
    transition: left 0.8s cubic-bezier(0.16, 1, 0.3, 1), top 0.8s cubic-bezier(0.16, 1, 0.3, 1), width 0.8s cubic-bezier(0.16, 1, 0.3, 1), height 0.8s cubic-bezier(0.16, 1, 0.3, 1);
}

.ai-float-button {
    transition: transform 0.8s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s, width 0.8s cubic-bezier(0.16, 1, 0.3, 1), height 0.8s cubic-bezier(0.16, 1, 0.3, 1), border-radius 0.25s ease-out;
}

/* 拖动中外层单独成层只做位移；按钮自身不过渡，否则跟手有拖尾 */
.ai-float-dragging {
    will-change: transform;
}

.ai-float-dragging .ai-float-button {
    transition: box-shadow 0.2s;
}

@media (prefers-reduced-motion: reduce) {
    .ai-float-snap,
    .ai-float-button {
        transition: none;
    }
}
</style>
