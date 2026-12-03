/**
 * 跟手拖动关闭：底部面板下拉关闭，轻提示 / 通知上滑关闭
 * - 触屏用 touch 事件（能在页面滚动前接管），鼠标只能从 handle 指定的位置拖
 * - 第一下明显移动定方向：横向为主、朝关闭的反方向、或起点所在的滚动区还没滚到头（如面板正文没滚到顶），都不接管，交给滚动
 * - 跟手期间直接写元素的 transform（每帧最多一次），不走响应式渲染，保证 iOS 上跟手顺滑
 * - 松手时拖过元素高度的 30%（24～150px）或快速甩动即关闭，否则回弹
 * - 关闭时元素停在松手的位置，由调用方接着播离场动画（CSS 动画以行内 transform 为起点）
 */
import {type Ref} from 'vue'
import {useEventListener} from '@vueuse/core'

export interface SwipeOptions {
    /** 关闭方向 */
    direction: 'up' | 'down'
    onDismiss: () => void
    /** 开始跟手（如暂停计时） */
    onStart?: () => void
    /** 没拖够、回弹 */
    onCancel?: () => void
    /** 跟手中每帧调用，progress 为 0～1（位移 / 元素高度），如让遮罩变淡 */
    onMove?: (progress: number) => void
    /** 鼠标能否从这个元素开始拖，不传则鼠标不能拖 */
    handle?: (target: Element) => boolean
}

// 小于这个距离当作点击
const SLOP = 6
// 甩动速度（px/ms）
const FLICK_VELOCITY = 0.5
// 回弹
const SPRING_BACK = 'transform 0.3s cubic-bezier(0.16, 1, 0.3, 1)'

export function useSwipeDismiss(target: Ref<HTMLElement | null | undefined>, options: SwipeOptions): {
    /** 当前位移（px，向上为负），没拖时为 0 */
    offset: () => number
} {
    const sign = options.direction === 'down' ? 1 : -1

    let start: {x: number, y: number, el: Element} | null = null
    let dragging = false
    let offset = 0
    let height = 0
    let last = {y: 0, time: 0}
    let velocity = 0
    let frame = 0

    // 起点到 target 之间有滚动区还能往关闭的反方向滚（下拉时没滚到顶、上滑时没滚到底）
    function canScrollBack(el: Element): boolean {
        for (let node: Element | null = el; node && node !== target.value; node = node.parentElement) {
            const {overflowY} = getComputedStyle(node)
            if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
                const scrolled = sign > 0 ? node.scrollTop > 0 : node.scrollTop + node.clientHeight < node.scrollHeight - 1
                if (scrolled) {
                    return true
                }
            }
        }
        return false
    }

    function render() {
        frame = 0
        const el = target.value
        if (el) {
            el.style.transform = offset ? `translate3d(0, ${offset}px, 0)` : ''
        }
        options.onMove?.(height ? Math.min(Math.abs(offset) / height, 1) : 0)
    }

    function begin(x: number, y: number, el: Element) {
        start = {x, y, el}
        offset = 0
        last = {y, time: performance.now()}
        velocity = 0
    }

    // 返回 true 表示由这里接管（调用方要阻止默认滚动）
    function move(x: number, y: number): boolean {
        const el = target.value
        if (!start || !el) {
            return false
        }
        const delta = (y - start.y) * sign
        if (!dragging) {
            const dx = Math.abs(x - start.x)
            if (Math.max(dx, Math.abs(delta)) < SLOP) {
                return false
            }
            if (dx > Math.abs(delta) || delta < 0 || canScrollBack(start.el)) {
                start = null
                return false
            }
            dragging = true
            // 拖动期间只读这一次布局
            height = el.offsetHeight
            el.style.transition = 'none'
            el.style.willChange = 'transform'
            options.onStart?.()
        }
        const now = performance.now()
        if (now > last.time) {
            velocity = (y - last.y) * sign / (now - last.time)
            last = {y, time: now}
        }
        offset = Math.max(0, delta) * sign
        frame ||= requestAnimationFrame(render)
        return true
    }

    function end() {
        start = null
        if (!dragging) {
            return
        }
        dragging = false
        cancelAnimationFrame(frame)
        render()
        const el = target.value
        const distance = Math.abs(offset)
        const threshold = Math.min(Math.max(height * 0.3, 24), 150)
        if (el) {
            el.style.willChange = ''
            el.style.transition = ''
        }
        if (distance > threshold || (velocity > FLICK_VELOCITY && distance > SLOP)) {
            options.onDismiss()
        } else {
            offset = 0
            if (el) {
                el.style.transition = SPRING_BACK
                el.style.transform = ''
            }
            options.onCancel?.()
        }
    }

    useEventListener(target, 'touchstart', (event: TouchEvent) => {
        const touch = event.touches[0]
        if (event.touches.length === 1 && touch) {
            begin(touch.clientX, touch.clientY, event.target as Element)
        } else {
            start = null
        }
    }, {passive: true})

    useEventListener(target, 'touchmove', (event: TouchEvent) => {
        const touch = event.touches[0]
        if (touch && move(touch.clientX, touch.clientY) && event.cancelable) {
            event.preventDefault()
        }
    }, {passive: false})

    useEventListener(target, 'touchend', end)
    useEventListener(target, 'touchcancel', end)
    // 回弹结束去掉过渡，不影响之后的动画
    useEventListener(target, 'transitionend', (event: TransitionEvent) => {
        if (event.target === event.currentTarget && event.propertyName === 'transform' && !dragging) {
            (event.currentTarget as HTMLElement).style.transition = ''
        }
    })

    // 鼠标：从 handle 开始拖，松开后吞掉这次点击
    useEventListener(target, 'pointerdown', (event: PointerEvent) => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || !options.handle?.(event.target as Element)) {
            return
        }
        event.preventDefault()
        begin(event.clientX, event.clientY, event.target as Element)
        const stopMove = useEventListener(window, 'pointermove', (e: PointerEvent) => move(e.clientX, e.clientY))
        const stopUp = useEventListener(window, 'pointerup', () => {
            stopMove()
            stopUp()
            if (dragging) {
                const stopClick = useEventListener(window, 'click', (e: MouseEvent) => {
                    e.stopPropagation()
                    stopClick()
                }, {capture: true})
                setTimeout(stopClick)
            }
            end()
        })
    })

    return {
        offset: () => offset,
    }
}
