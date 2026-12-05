<script setup lang="ts">
/**
 * AI 助手窗口：三种呈现，内容（标题栏 + 正文）相同
 * - 浮窗（chat，宽屏）：右下角浮出，标题栏拖动、8 个方向缩放（380×400 ～ 800×900，离窗口边至少 12px），
 *   位置（记水平、垂直各一个距离，按所在半区决定从哪边算）与尺寸存 IDB；全屏切换（按钮或双击标题栏）
 * - 底部面板（chat，窄屏）：状态栏下方铺满，带遮罩
 * - 弹窗（modal）：靠上居中，空会话 440 宽，有内容后 600 宽
 * 浮窗接入返回链（Esc / 返回手势 / Cmd+W）：全屏时先退出全屏，再关闭
 * 浮窗要盖在别的层上面：在窗口外操作或 AI 页面操作打开了新的层（如点了页面上的任务）时把自己移到最上面；从窗口里打开的（确认框、AI 回复里点开的任务）留在上面
 */
import {computed, nextTick, onScopeDispose, reactive, ref, useTemplateRef, watch} from 'vue'
import {useEventListener, useMediaQuery, useWindowSize} from '@vueuse/core'
import {Maximize, Minimize, Sparkles, X} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {idbGet, idbSet} from '@/storage/idb'
import DooIcon from '@/ui/DooIcon.vue'
import DooModal from '@/ui/DooModal.vue'
import {useFreeFocus} from '@/ui/layer/free-focus'
import {onLayerPush, useLayer} from '@/ui/layer/stack'
import {useNarrow} from '@/ui/viewport'
import {floatAnchor} from './float-anchor'
import {onOperation} from './operation'

declare module '@/storage/idb' {
    interface IdbSchema {
        /** JSON：{x, y, fromRight, fromBottom} */
        'aiAssistant.chatPosition': string
        /** JSON：{width, height} */
        'aiAssistant.chatSize': string
    }
}

const {mode, title, wide = false, restoreFocus = true} = defineProps<{
    mode: 'chat' | 'modal'
    title: string
    /** 弹窗：有内容时加宽 */
    wide?: boolean
    /** 弹窗关闭后是否把焦点还给触发元素 */
    restoreFocus?: boolean
}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    closed: []
}>()

defineSlots<{
    /** sheet：手机上的底部面板，内容要自己让出底部安全区（底色跟着输入区） */
    default?(props: {sheet: boolean}): unknown
    /** 标题右侧的按钮（新会话、历史） */
    actions?(): unknown
}>()

const MARGIN = 12
const MIN = {width: 380, height: 400}
const MAX = {width: 800, height: 900}
const DEFAULT_SIZE = {width: 460, height: 600}

const narrow = useNarrow()
const viewport = useWindowSize()
const floating = computed(() => mode === 'chat' && !narrow.value)
const floatOpen = computed(() => open.value && floating.value)
const windowEl = useTemplateRef<HTMLElement>('windowEl')
// 浮窗不挡页面，弹窗开着时也要能点、能输入
useFreeFocus(windowEl)

const fullscreen = ref(false)
const ready = ref(false)
const moving = ref(false)
const position = reactive({x: 24, y: 24, fromRight: true, fromBottom: true})
const size = reactive({...DEFAULT_SIZE})

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(value, max))
}

const left = computed(() => position.fromRight ? viewport.width.value - size.width - position.x : position.x)
const top = computed(() => position.fromBottom ? viewport.height.value - size.height - position.y : position.y)

const floatStyle = computed(() => fullscreen.value
    ? {zIndex: zIndex.value}
    : {zIndex: zIndex.value, left: `${left.value}px`, top: `${top.value}px`, width: `${size.width}px`, height: `${size.height}px`})

// ==================== 位置与尺寸 ====================

function parse<T>(raw: string | undefined): Partial<T> | null {
    try {
        const value: unknown = raw ? JSON.parse(raw) : null
        return value && typeof value === 'object' ? value as Partial<T> : null
    } catch {
        return null
    }
}

/** 尺寸不超过窗口，位置不出界 */
function constrain() {
    size.width = clamp(size.width, MIN.width, Math.max(MIN.width, Math.min(MAX.width, viewport.width.value - MARGIN * 2)))
    size.height = clamp(size.height, MIN.height, Math.max(MIN.height, Math.min(MAX.height, viewport.height.value - MARGIN * 2)))
    position.x = clamp(position.x, MARGIN, viewport.width.value - size.width - MARGIN)
    position.y = clamp(position.y, MARGIN, viewport.height.value - size.height - MARGIN)
}

async function load() {
    const [savedSize, savedPosition] = await Promise.all([idbGet('aiAssistant.chatSize'), idbGet('aiAssistant.chatPosition')])
    const sizeValue = parse<typeof size>(savedSize)
    if (typeof sizeValue?.width === 'number' && typeof sizeValue.height === 'number') {
        size.width = sizeValue.width
        size.height = sizeValue.height
    }
    const positionValue = parse<typeof position>(savedPosition)
    if (typeof positionValue?.x === 'number' && typeof positionValue.y === 'number') {
        Object.assign(position, {x: positionValue.x, y: positionValue.y, fromRight: positionValue.fromRight !== false, fromBottom: positionValue.fromBottom !== false})
    }
    constrain()
    ready.value = true
}

function save() {
    void idbSet('aiAssistant.chatPosition', JSON.stringify(position))
    void idbSet('aiAssistant.chatSize', JSON.stringify(size))
}

/** 由左上角坐标换算：窗口中心在哪个半区就从哪边算距离 */
function placeAt(x: number, y: number) {
    const fromRight = x + size.width / 2 >= viewport.width.value / 2
    const fromBottom = y + size.height / 2 >= viewport.height.value / 2
    Object.assign(position, {
        x: fromRight ? viewport.width.value - size.width - x : x,
        y: fromBottom ? viewport.height.value - size.height - y : y,
        fromRight,
        fromBottom,
    })
}

let loading: Promise<void> | undefined

function ensureLoaded(): Promise<void> {
    loading ??= load()
    return loading
}

// 变成浮窗就读出位置与尺寸（第一次打开时和打开同时发生，动画会等它读完）
watch(floating, value => {
    if (value) {
        void ensureLoaded()
    }
}, {immediate: true})

watch(floatOpen, value => {
    if (!value) {
        stopMoving?.()
        fullscreen.value = false
    }
})

watch([viewport.width, viewport.height], () => {
    if (ready.value) {
        constrain()
    }
})

// ==================== 拖动与缩放 ====================

let stopMoving: (() => void) | undefined

function track(event: PointerEvent, onMove: (dx: number, dy: number) => void) {
    stopMoving?.()
    const startX = event.clientX
    const startY = event.clientY
    const captureEl = event.currentTarget instanceof Element ? event.currentTarget : null
    const pointerId = event.pointerId
    try {
        captureEl?.setPointerCapture(pointerId)
    } catch {
        // ignore unsupported pointer capture
    }
    moving.value = true
    const cleanups = [
        useEventListener(window, 'pointermove', (move: PointerEvent) => {
            if (move.buttons === 0) {
                stopMoving?.()
                return
            }
            onMove(move.clientX - startX, move.clientY - startY)
        }),
        useEventListener(window, 'pointerup', () => stopMoving?.()),
        useEventListener(window, 'pointercancel', () => stopMoving?.()),
        useEventListener(window, 'contextmenu', () => stopMoving?.()),
        useEventListener(window, 'blur', () => stopMoving?.()),
    ]
    stopMoving = () => {
        cleanups.forEach(cleanup => cleanup())
        stopMoving = undefined
        try {
            if (captureEl?.hasPointerCapture(pointerId)) {
                captureEl.releasePointerCapture(pointerId)
            }
        } catch {
            // ignore
        }
        moving.value = false
        save()
    }
}

function onDragStart(event: PointerEvent) {
    if (event.button !== 0 || fullscreen.value || (event.target as Element).closest('button')) {
        return
    }
    event.preventDefault()
    const startLeft = left.value
    const startTop = top.value
    track(event, (dx, dy) => {
        placeAt(
            clamp(startLeft + dx, MARGIN, viewport.width.value - size.width - MARGIN),
            clamp(startTop + dy, MARGIN, viewport.height.value - size.height - MARGIN),
        )
    })
}

type Direction = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

const HANDLES: {direction: Direction, class: string}[] = [
    {direction: 'n', class: 'inset-x-2 top-0 h-1.5 cursor-n-resize'},
    {direction: 's', class: 'inset-x-2 bottom-0 h-1.5 cursor-s-resize'},
    {direction: 'e', class: 'inset-y-2 right-0 w-1.5 cursor-e-resize'},
    {direction: 'w', class: 'inset-y-2 left-0 w-1.5 cursor-w-resize'},
    {direction: 'ne', class: 'top-0 right-0 size-3 cursor-ne-resize'},
    {direction: 'nw', class: 'top-0 left-0 size-3 cursor-nw-resize'},
    {direction: 'se', class: 'right-0 bottom-0 size-3 cursor-se-resize'},
    {direction: 'sw', class: 'bottom-0 left-0 size-3 cursor-sw-resize'},
]

function onResizeStart(event: PointerEvent, direction: Direction) {
    if (event.button !== 0) {
        return
    }
    event.preventDefault()
    const start = {left: left.value, top: top.value, width: size.width, height: size.height}
    track(event, (dx, dy) => {
        const maxWidth = Math.min(MAX.width, viewport.width.value - MARGIN * 2)
        const maxHeight = Math.min(MAX.height, viewport.height.value - MARGIN * 2)
        const width = clamp(start.width + (direction.includes('e') ? dx : direction.includes('w') ? -dx : 0), MIN.width, maxWidth)
        const height = clamp(start.height + (direction.includes('s') ? dy : direction.includes('n') ? -dy : 0), MIN.height, maxHeight)
        // 从左边、上边拉时右下角不动
        const x = direction.includes('w') ? start.left + start.width - width : start.left
        const y = direction.includes('n') ? start.top + start.height - height : start.top
        size.width = width
        size.height = height
        placeAt(clamp(x, MARGIN, viewport.width.value - width - MARGIN), clamp(y, MARGIN, viewport.height.value - height - MARGIN))
    })
}

onScopeDispose(() => stopMoving?.())

// ==================== 层级与返回链 ====================

function back() {
    if (fullscreen.value) {
        fullscreen.value = false
    } else {
        open.value = false
    }
}

const {zIndex, raise, isTop, onEscape} = useLayer(floatOpen, {onBack: back})

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
        onEscape(event)
    }
})

let raising = false
function raiseToTop() {
    raising = true
    raise()
    raising = false
}

// 最近一次操作（按下、按键）是不是在窗口里；在窗口里按下时，被盖住的窗口提到最上层（不带遮罩的层才点得到，如微应用窗口）
// 下拉菜单这类依附在触发元素上的弹层渲染在窗口外，在里面操作沿用打开它时的判断（如历史菜单里点"清空历史记录"弹出的确认框留在窗口上面）
let actedInside = false
const markActor = (event: Event) => {
    const target = event.target as Element
    if (target.closest?.('[data-reka-popper-content-wrapper]')) {
        return
    }
    actedInside = !!windowEl.value?.contains(target)
    if (actedInside && event.type === 'pointerdown' && !isTop()) {
        raiseToTop()
    }
}
useEventListener(document, 'pointerdown', markActor, {capture: true})
useEventListener(document, 'keydown', markActor, {capture: true})

// AI 执行页面操作时，最近一次操作就不是用户在窗口里按的了（那次按键只是发消息），它打开的弹层按窗口外打开的算，不盖住窗口
onScopeDispose(onOperation(() => {
    actedInside = false
}))

// 从窗口外打开的弹层不盖住窗口；从窗口里打开的（如点了回复里的任务）留在窗口上面
onScopeDispose(onLayerPush(() => {
    if (raising || actedInside || !floatOpen.value) {
        return
    }
    queueMicrotask(raiseToTop)
}))

function toggleFullscreen() {
    fullscreen.value = !fullscreen.value
}

/**
 * 点了 AI 回复里的链接（任务、会话等），跳转前收起窗口：
 * 弹窗、窄屏直接关闭（会挡住目标）；浮窗全屏时退出全屏；浮窗本来就小，不动
 */
function prepareForNavigate() {
    if (!floating.value) {
        open.value = false
    } else if (fullscreen.value) {
        fullscreen.value = false
    }
}

// ==================== 打开 / 关闭动画 ====================

const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

/** 从浮动按钮放大出来、缩回按钮；没有按钮（隐藏了 / 全屏）时淡入淡出 */
function animateWindow(el: Element, show: boolean, done: () => void) {
    // 位置还没读出来就打开了：等摆到最终位置再起动画
    if (show && !ready.value) {
        void ensureLoaded().then(() => nextTick()).then(() => animateWindow(el, show, done))
        return
    }
    const anchor = fullscreen.value || reducedMotion.value ? null : floatAnchor()
    let frames: Keyframe[]
    if (anchor) {
        const rect = el.getBoundingClientRect()
        const dx = anchor.x - (rect.left + rect.width / 2)
        const dy = anchor.y - (rect.top + rect.height / 2)
        frames = [
            {transform: `translate(${dx}px, ${dy}px) scale(0.1)`, opacity: 0},
            {transform: 'none', opacity: 1},
        ]
    } else {
        frames = [{opacity: 0}, {opacity: 1}]
    }
    const animation = el.animate(show ? frames : frames.reverse(), {
        duration: show ? 320 : 220,
        easing: show ? 'cubic-bezier(0.16, 1, 0.3, 1)' : 'cubic-bezier(0.4, 0, 1, 1)',
        fill: 'forwards',
    })
    // 打开的动画播完就撤掉，不留 transform（标题栏拖动、缩放按 left / top 算）
    animation.onfinish = () => {
        if (show) {
            animation.cancel()
        }
        done()
        if (!show) {
            emit('closed')
        }
    }
}

defineExpose({prepareForNavigate})
</script>

<template>
    <template v-if="floating">
        <Teleport to="body">
            <!-- 拖动/缩放期间铺一层透明拦截膜，防止指针滑入底层 iframe 后丢失 pointerup -->
            <div v-if="open && moving" class="fixed inset-0 cursor-move select-none" :style="{zIndex: zIndex - 1}" />
            <!-- appear：第一次从浮动按钮打开时，浮窗和 open 同时出现，也要有展开动画 -->
            <Transition appear :css="false" @enter="(el, done) => animateWindow(el, true, done)" @leave="(el, done) => animateWindow(el, false, done)">
                <div
                    v-if="open"
                    ref="windowEl"
                    data-ai-assistant-ui="true"
                    class="pointer-events-auto fixed flex flex-col overflow-hidden bg-surface shadow-lg"
                    :class="[
                        fullscreen ? 'inset-3 rounded-2xl' : 'rounded-2xl',
                        !ready && 'opacity-0',
                        moving && 'select-none',
                    ]"
                    :style="floatStyle"
                >
                    <div
                        class="flex h-[50px] shrink-0 items-center gap-2 pr-2.5 pl-4 select-none"
                        :class="!fullscreen && 'cursor-move'"
                        @pointerdown="onDragStart"
                        @dblclick="toggleFullscreen"
                    >
                        <DooIcon :icon="Sparkles" class="text-[18px] text-text" />
                        <span class="min-w-0 flex-1 truncate text-[17px] font-medium text-text">{{ title }}</span>
                        <slot name="actions" />
                        <button
                            type="button"
                            class="flex size-7 cursor-pointer items-center justify-center rounded-md text-[18px] text-text-3 transition-colors hover:bg-fill hover:text-text-2"
                            :aria-label="fullscreen ? $L('退出全屏') : $L('全屏')"
                            @click="toggleFullscreen"
                        >
                            <DooIcon :icon="fullscreen ? Minimize : Maximize" />
                        </button>
                        <button
                            type="button"
                            class="group/close flex size-7 cursor-pointer items-center justify-center text-[22px] text-text-3 hover:text-text-2"
                            :aria-label="$L('关闭')"
                            @click="open = false"
                        >
                            <DooIcon :icon="X" :stroke-width="1.5" class="transition-transform duration-200 group-hover/close:-rotate-90" />
                        </button>
                    </div>
                    <div class="flex min-h-0 flex-1 flex-col">
                        <slot :sheet="false" />
                    </div>
                    <template v-if="!fullscreen">
                        <div
                            v-for="handle in HANDLES"
                            :key="handle.direction"
                            class="absolute z-10"
                            :class="handle.class"
                            @pointerdown="onResizeStart($event, handle.direction)"
                        />
                    </template>
                </div>
            </Transition>
        </Teleport>
    </template>
    <DooModal
        v-else
        v-model:open="open"
        bare
        :placement="mode === 'chat' ? 'sheet' : 'top'"
        :width="wide ? 600 : 440"
        :restore-focus="restoreFocus"
        class="transition-[width] duration-300"
        @closed="emit('closed')"
    >
        <div
            data-ai-assistant-ui="true"
            class="flex shrink-0 items-center gap-2 pr-2.5 pl-6"
            :class="mode === 'chat' ? 'h-[54px] pl-4' : 'h-[60px]'"
        >
            <DooIcon :icon="Sparkles" class="text-[18px] text-text" />
            <span class="min-w-0 flex-1 truncate text-[18px] font-medium text-text">{{ title }}</span>
            <slot name="actions" />
            <button
                type="button"
                class="group/close flex size-8 cursor-pointer items-center justify-center text-[24px] text-text-3 hover:text-text-2"
                :aria-label="$L('关闭')"
                @click="open = false"
            >
                <DooIcon :icon="X" :stroke-width="1.5" class="transition-transform duration-200 group-hover/close:-rotate-90" />
            </button>
        </div>
        <div data-ai-assistant-ui="true" class="flex min-h-0 flex-1 flex-col">
            <slot :sheet="mode === 'chat'" />
        </div>
    </DooModal>
</template>
