<script setup lang="ts">
/**
 * 桌面端的浮动窗口（presentation: window）：可以同时开多个，点哪个哪个到最前；登记到浮层栈（Esc、Cmd+W 返回最上层：应用登记了 onNativeBack 时交给应用，否则离开，不问应用）
 * - 离开后隐藏着保留内容（位置、大小、应用状态都在），侧栏「已打开的应用」点回来
 * - 窗口参数见 app.window：初始宽高；mask 带遮罩（mask_closable 时点遮罩离开）；draggable 可拖动（否则始终居中）；resizable 可缩放
 * - 外框一条和窗口底色相同的边、不加阴影（应用不设底色或底色相同时看起来无边框）
 * - 拖动：default 按住标题栏（高 48），immersive 按住顶部 32 高的一条（胶囊左边）；缩放：8 个方向；拖动、缩放时 iframe 不接指针事件
 * - 位置大小按应用记住（preferences.saveWindowRect），不可拖动的只用记住的大小，不可缩放的只用记住的位置
 * - 置顶：按下窗口（含点进 iframe，靠 window blur 后焦点落在窗口的 iframe 上判断）、侧栏「已打开的应用」再点一次（lastOpenAt 变了）
 */
import {computed, onScopeDispose, reactive, ref, useTemplateRef, watch} from 'vue'
import {useEventListener, useWindowSize} from '@vueuse/core'
import {useFreeFocus} from '@/ui/layer/free-focus'
import {useLayer} from '@/ui/layer/stack'
import {backMicroApp, leaveMicroApp, typingInHost, type MicroAppInstance} from './host'
import MicroAppSurface from './MicroAppSurface.vue'
import {saveWindowRect, windowRect} from './preferences'

const {app} = defineProps<{
    app: MicroAppInstance
}>()

const MARGIN = 12
const MIN = {width: 320, height: 240}

const open = computed(() => app.isOpen)
const options = computed(() => app.window)
const viewport = useWindowSize()
const windowEl = useTemplateRef<HTMLElement>('windowEl')
// 不带遮罩时主程序的弹窗开着也要能点进窗口
useFreeFocus(windowEl)

function leave() {
    void leaveMicroApp(app.name)
}

const {zIndex, raise, isTop, onEscape} = useLayer(open, () => ({mask: options.value.mask, onBack: () => backMicroApp(app.name), retainIframeFocus: true}))

// ==================== 位置与尺寸 ====================

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(value, max))
}

const rect = reactive(initialRect())
const moving = ref(false)

function initialRect() {
    const saved = windowRect(app.name)
    const width = options.value.resizable && saved ? saved.width : options.value.width
    const height = options.value.resizable && saved ? saved.height : options.value.height
    if (options.value.draggable && saved) {
        return {x: saved.x, y: saved.y, width, height}
    }
    return {x: (viewport.width.value - width) / 2, y: (viewport.height.value - height) / 2, width, height}
}

/** 尺寸不超过窗口、位置不出界；不可拖动的始终居中 */
function constrain() {
    rect.width = clamp(rect.width, Math.min(MIN.width, viewport.width.value - MARGIN * 2), viewport.width.value - MARGIN * 2)
    rect.height = clamp(rect.height, Math.min(MIN.height, viewport.height.value - MARGIN * 2), viewport.height.value - MARGIN * 2)
    if (options.value.draggable) {
        rect.x = clamp(rect.x, MARGIN, viewport.width.value - rect.width - MARGIN)
        rect.y = clamp(rect.y, MARGIN, viewport.height.value - rect.height - MARGIN)
    } else {
        rect.x = (viewport.width.value - rect.width) / 2
        rect.y = (viewport.height.value - rect.height) / 2
    }
}

constrain()
watch([viewport.width, viewport.height], constrain)

const windowStyle = computed(() => ({
    zIndex: zIndex.value,
    left: `${rect.x}px`,
    top: `${rect.y}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
}))

// ==================== 拖动与缩放 ====================

let stopMoving: (() => void) | undefined

function track(event: PointerEvent, onMove: (dx: number, dy: number) => void) {
    const startX = event.clientX
    const startY = event.clientY
    moving.value = true
    const cleanups = [
        useEventListener(window, 'pointermove', (move: PointerEvent) => onMove(move.clientX - startX, move.clientY - startY)),
        useEventListener(window, 'pointerup', () => stopMoving?.()),
        useEventListener(window, 'pointercancel', () => stopMoving?.()),
        useEventListener(window, 'contextmenu', () => stopMoving?.()),
    ]
    stopMoving = () => {
        cleanups.forEach(cleanup => cleanup())
        stopMoving = undefined
        moving.value = false
        saveWindowRect(app.name, rect)
    }
}

function onDragStart(event: PointerEvent) {
    if (!options.value.draggable || event.button !== 0 || (event.target as Element).closest('button')) {
        return
    }
    event.preventDefault()
    const start = {x: rect.x, y: rect.y}
    track(event, (dx, dy) => {
        rect.x = clamp(start.x + dx, MARGIN, viewport.width.value - rect.width - MARGIN)
        rect.y = clamp(start.y + dy, MARGIN, viewport.height.value - rect.height - MARGIN)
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
    const start = {...rect}
    // 不可拖动的始终居中：两边对称缩放
    const centered = !options.value.draggable
    track(event, (dx, dy) => {
        const scale = centered ? 2 : 1
        const maxWidth = viewport.width.value - MARGIN * 2
        const maxHeight = viewport.height.value - MARGIN * 2
        const width = clamp(start.width + scale * (direction.includes('e') ? dx : direction.includes('w') ? -dx : 0), MIN.width, maxWidth)
        const height = clamp(start.height + scale * (direction.includes('s') ? dy : direction.includes('n') ? -dy : 0), MIN.height, maxHeight)
        rect.width = width
        rect.height = height
        if (centered) {
            constrain()
            return
        }
        // 从左边、上边拉时右下角不动
        const x = direction.includes('w') ? start.x + start.width - width : start.x
        const y = direction.includes('n') ? start.y + start.height - height : start.y
        rect.x = clamp(x, MARGIN, viewport.width.value - width - MARGIN)
        rect.y = clamp(y, MARGIN, viewport.height.value - height - MARGIN)
    })
}

onScopeDispose(() => stopMoving?.())

// ==================== 层级 ====================

function raiseToTop() {
    if (open.value && !isTop()) {
        raise()
    }
}

useEventListener(document, 'pointerdown', (event: PointerEvent) => {
    if (windowEl.value?.contains(event.target as Node)) {
        raiseToTop()
    }
}, {capture: true})

// 点进 iframe 时主页面收不到 pointerdown，只有 window 失焦
useEventListener(window, 'blur', () => {
    setTimeout(() => {
        const active = document.activeElement
        if (active instanceof HTMLIFrameElement && windowEl.value?.contains(active)) {
            raiseToTop()
        }
    })
})

watch(() => app.lastOpenAt, raiseToTop)

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !typingInHost(event)) {
        onEscape(event)
    }
})

// 按下和松开都在遮罩上才算点遮罩
let pressOnMask = false

function onMaskClick(event: MouseEvent) {
    if (pressOnMask && event.target === event.currentTarget && options.value.mask_closable) {
        leave()
    }
    pressOnMask = false
}
</script>

<template>
    <Teleport to="body">
        <div
            v-if="open && options.mask"
            class="fixed inset-0"
            :style="{zIndex}"
            @pointerdown="pressOnMask = $event.target === $event.currentTarget"
            @click="onMaskClick"
        />
        <Transition appear enter-active-class="animate-modal-wide-in" leave-active-class="animate-modal-wide-out">
            <div
                v-show="open"
                ref="windowEl"
                class="pointer-events-auto fixed overflow-hidden rounded-xl shadow-window"
                :class="moving && 'select-none [&_iframe]:pointer-events-none'"
                :style="windowStyle"
            >
                <MicroAppSurface :app="app" :draggable="options.draggable" @drag="onDragStart" />
                <div
                    v-if="options.draggable && app.chrome === 'immersive'"
                    class="absolute inset-x-0 top-0 z-10 h-3 cursor-move"
                    @pointerdown="onDragStart"
                />
                <template v-if="options.resizable">
                    <div
                        v-for="handle in HANDLES"
                        :key="handle.direction"
                        class="absolute z-20"
                        :class="handle.class"
                        @pointerdown="onResizeStart($event, handle.direction)"
                    />
                </template>
            </div>
        </Transition>
    </Teleport>
</template>
