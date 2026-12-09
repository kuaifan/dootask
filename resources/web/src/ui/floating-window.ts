/**
 * 无遮罩自由浮窗通用交互：标题栏拖动、8 方向缩放、全屏/最大化、视口防出界、位置与尺寸持久化、点击置顶、焦点穿透与 Esc 返回链
 */
import {computed, onScopeDispose, reactive, ref, watch, type Ref} from 'vue'
import {useEventListener, useWindowSize} from '@vueuse/core'
import {useFreeFocus} from './layer/free-focus'
import {useLayer} from './layer/stack'

export type FloatingDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

export interface FloatingPosition {
    x: number
    y: number
    fromRight: boolean
    fromBottom: boolean
}

export interface FloatingSize {
    width: number
    height: number
}

export interface FloatingWindowState {
    position: FloatingPosition
    size: FloatingSize
}

export interface FloatingWindowOptions {
    open: Ref<boolean>
    element: Ref<HTMLElement | null>
    min: FloatingSize
    max?: Partial<FloatingSize>
    defaultSize: FloatingSize
    defaultPosition?: 'center' | FloatingPosition
    margin?: number
    load?: () => Promise<{position?: Partial<FloatingPosition> | null, size?: Partial<FloatingSize> | null}>
    save?: (state: FloatingWindowState) => void
    onClose: () => void
}

export const RESIZE_HANDLES: readonly {direction: FloatingDirection, class: string}[] = [
    {direction: 'n', class: 'inset-x-2 top-0 h-1.5 cursor-n-resize'},
    {direction: 's', class: 'inset-x-2 bottom-0 h-1.5 cursor-s-resize'},
    {direction: 'e', class: 'inset-y-2 right-0 w-1.5 cursor-e-resize'},
    {direction: 'w', class: 'inset-y-2 left-0 w-1.5 cursor-w-resize'},
    {direction: 'ne', class: 'top-0 right-0 size-3 cursor-ne-resize'},
    {direction: 'nw', class: 'top-0 left-0 size-3 cursor-nw-resize'},
    {direction: 'se', class: 'right-0 bottom-0 size-3 cursor-se-resize'},
    {direction: 'sw', class: 'bottom-0 left-0 size-3 cursor-sw-resize'},
]

const INTERACTIVE_SELECTOR = 'button, a, input, textarea, select, [role="button"], [contenteditable], [data-no-drag]'

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(value, max))
}

export function isInteractiveTarget(target: EventTarget | null): boolean {
    return target instanceof Element && !!target.closest(INTERACTIVE_SELECTOR)
}

export function useFloatingWindow(options: FloatingWindowOptions) {
    const margin = options.margin ?? 12
    const viewport = useWindowSize()

    // 浮窗无遮罩，允许在带遮罩弹窗（如任务弹窗）打开时仍能正常点击、输入
    useFreeFocus(options.element)

    const fullscreen = ref(false)
    const moving = ref(false)
    const ready = ref(!options.load)

    const size = reactive<FloatingSize>({...options.defaultSize})
    const position = reactive<FloatingPosition>(
        options.defaultPosition && options.defaultPosition !== 'center'
            ? {...options.defaultPosition}
            : {x: 0, y: 0, fromRight: false, fromBottom: false},
    )
    let positioned = options.defaultPosition !== undefined && options.defaultPosition !== 'center'

    function maxBounds() {
        const availWidth = Math.max(200, viewport.width.value - margin * 2)
        const availHeight = Math.max(200, viewport.height.value - margin * 2)
        return {
            width: options.max?.width ? Math.min(options.max.width, availWidth) : availWidth,
            height: options.max?.height ? Math.min(options.max.height, availHeight) : availHeight,
        }
    }

    /** 由左上角坐标换算半区锚点：窗口中心在哪个半区就从哪边算距离 */
    function placeAt(x: number, y: number) {
        const fromRight = x + size.width / 2 >= viewport.width.value / 2
        const fromBottom = y + size.height / 2 >= viewport.height.value / 2
        Object.assign(position, {
            x: fromRight ? viewport.width.value - size.width - x : x,
            y: fromBottom ? viewport.height.value - size.height - y : y,
            fromRight,
            fromBottom,
        })
        positioned = true
    }

    /** 尺寸不超过视口上限，位置不出界；未定位过时默认居中 */
    function constrain() {
        const bounds = maxBounds()
        size.width = clamp(size.width, Math.min(options.min.width, bounds.width), bounds.width)
        size.height = clamp(size.height, Math.min(options.min.height, bounds.height), bounds.height)
        if (!positioned) {
            placeAt(
                Math.max(margin, (viewport.width.value - size.width) / 2),
                Math.max(margin, (viewport.height.value - size.height) / 2),
            )
            positioned = false
            return
        }
        position.x = clamp(position.x, margin, Math.max(margin, viewport.width.value - size.width - margin))
        position.y = clamp(position.y, margin, Math.max(margin, viewport.height.value - size.height - margin))
    }

    constrain()

    const left = computed(() => position.fromRight ? viewport.width.value - size.width - position.x : position.x)
    const top = computed(() => position.fromBottom ? viewport.height.value - size.height - position.y : position.y)

    function back() {
        if (fullscreen.value) {
            fullscreen.value = false
        } else {
            options.onClose()
        }
    }

    const {zIndex, raise, isTop, onEscape} = useLayer(options.open, {onBack: back})

    const style = computed(() => fullscreen.value
        ? {zIndex: zIndex.value}
        : {
                zIndex: zIndex.value,
                left: `${left.value}px`,
                top: `${top.value}px`,
                width: `${size.width}px`,
                height: `${size.height}px`,
            })

    let stopMoving: (() => void) | undefined
    let loaded: Promise<void> | undefined
    function ensureLoaded(): Promise<void> {
        if (!options.load) {
            return Promise.resolve()
        }
        if (loaded) {
            return loaded
        }
        loaded = options.load()
            .then(saved => {
                if (typeof saved.size?.width === 'number' && typeof saved.size.height === 'number') {
                    size.width = saved.size.width
                    size.height = saved.size.height
                }
                if (typeof saved.position?.x === 'number' && typeof saved.position.y === 'number') {
                    Object.assign(position, {
                        x: saved.position.x,
                        y: saved.position.y,
                        fromRight: !!saved.position.fromRight,
                        fromBottom: !!saved.position.fromBottom,
                    })
                    positioned = true
                }
            })
            .catch(error => console.warn('[floating-window]', error))
            .finally(() => {
                constrain()
                ready.value = true
            })
        return loaded
    }

    watch(options.open, value => {
        if (value) {
            void ensureLoaded()
            constrain()
        } else {
            stopMoving?.()
            fullscreen.value = false
        }
    }, {immediate: true})

    watch([viewport.width, viewport.height], () => {
        if (ready.value) {
            constrain()
        }
    })

    // ==================== 拖动与缩放 ====================

    function track(event: PointerEvent, onMove: (dx: number, dy: number) => void) {
        stopMoving?.()
        const startX = event.clientX
        const startY = event.clientY
        const captureEl = event.currentTarget instanceof Element ? event.currentTarget : null
        const pointerId = event.pointerId
        try {
            captureEl?.setPointerCapture(pointerId)
        } catch {
            // 忽略不支持 pointer capture 的环境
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
            options.save?.({position: {...position}, size: {...size}})
        }
    }

    function onDragStart(event: PointerEvent) {
        if (event.button !== 0 || fullscreen.value || isInteractiveTarget(event.target)) {
            return
        }
        event.preventDefault()
        const startLeft = left.value
        const startTop = top.value
        track(event, (dx, dy) => {
            placeAt(
                clamp(startLeft + dx, margin, Math.max(margin, viewport.width.value - size.width - margin)),
                clamp(startTop + dy, margin, Math.max(margin, viewport.height.value - size.height - margin)),
            )
        })
    }

    function onResizeStart(event: PointerEvent, direction: FloatingDirection) {
        if (event.button !== 0 || fullscreen.value) {
            return
        }
        event.preventDefault()
        const start = {left: left.value, top: top.value, width: size.width, height: size.height}
        track(event, (dx, dy) => {
            const bounds = maxBounds()
            const minWidth = Math.min(options.min.width, bounds.width)
            const minHeight = Math.min(options.min.height, bounds.height)
            const width = clamp(start.width + (direction.includes('e') ? dx : direction.includes('w') ? -dx : 0), minWidth, bounds.width)
            const height = clamp(start.height + (direction.includes('s') ? dy : direction.includes('n') ? -dy : 0), minHeight, bounds.height)
            // 从左边、上边拉时右下角不动
            const x = direction.includes('w') ? start.left + start.width - width : start.left
            const y = direction.includes('n') ? start.top + start.height - height : start.top
            size.width = width
            size.height = height
            placeAt(
                clamp(x, margin, Math.max(margin, viewport.width.value - width - margin)),
                clamp(y, margin, Math.max(margin, viewport.height.value - height - margin)),
            )
        })
    }

    function toggleFullscreen() {
        fullscreen.value = !fullscreen.value
    }

    function raiseToTop() {
        if (options.open.value && !isTop()) {
            raise()
        }
    }

    useEventListener(document, 'pointerdown', (event: PointerEvent) => {
        if (options.open.value && options.element.value?.contains(event.target as Node)) {
            raiseToTop()
        }
    }, {capture: true})

    useEventListener(window, 'keydown', (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
            onEscape(event)
        }
    })

    onScopeDispose(() => stopMoving?.())

    return {
        zIndex,
        size,
        position,
        left,
        top,
        fullscreen,
        moving,
        ready,
        style,
        onDragStart,
        onResizeStart,
        toggleFullscreen,
        raiseToTop,
        ensureLoaded,
    }
}
