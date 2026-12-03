import {afterEach, describe, expect, it, vi} from 'vitest'
import {effectScope, ref} from 'vue'
import {useSwipeDismiss, type SwipeOptions} from './swipe'

function touch(el: Element, type: string, x = 0, y = 0) {
    const event = new Event(type, {bubbles: true, cancelable: true})
    const touches = type === 'touchend' ? [] : [{clientX: x, clientY: y}]
    Object.defineProperty(event, 'touches', {value: touches})
    el.dispatchEvent(event)
    return event
}

function setup(options: Partial<SwipeOptions> = {}) {
    const el = document.createElement('div')
    Object.defineProperty(el, 'offsetHeight', {value: 400})
    document.body.append(el)
    const onDismiss = vi.fn()
    const scope = effectScope()
    const swipe = scope.run(() => useSwipeDismiss(ref(el), {direction: 'down', onDismiss, ...options}))!
    return {el, swipe, onDismiss, stop: () => scope.stop()}
}

// 每步间隔 100ms，不算甩动
function drag(el: Element, from: [number, number], to: [number, number]) {
    vi.useFakeTimers()
    touch(el, 'touchstart', ...from)
    const steps = 5
    let last: Event | undefined
    for (let i = 1; i <= steps; i++) {
        vi.advanceTimersByTime(100)
        last = touch(el, 'touchmove', from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps)
    }
    return last!
}

afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
})

describe('useSwipeDismiss', () => {
    it('往关闭方向拖：跟手并阻止滚动，拖够了松手关闭', () => {
        const {el, swipe, onDismiss, stop} = setup()
        const move = drag(el, [100, 100], [100, 250])
        expect(move.defaultPrevented).toBe(true)
        expect(swipe.offset()).toBe(150)
        touch(el, 'touchend')
        expect(onDismiss).toHaveBeenCalledOnce()
        // 停在松手的位置，由离场动画接着走
        expect(el.style.transform).toBe('translate3d(0px, 150px, 0px)')
        stop()
    })

    it('没拖够松手回弹', () => {
        const {el, swipe, onDismiss, stop} = setup()
        drag(el, [100, 100], [100, 130])
        touch(el, 'touchend')
        expect(onDismiss).not.toHaveBeenCalled()
        expect(swipe.offset()).toBe(0)
        expect(el.style.transform).toBe('')
        stop()
    })

    it('反方向、横向为主的手势不接管', () => {
        const {el, swipe, stop} = setup()
        expect(drag(el, [100, 200], [100, 100]).defaultPrevented).toBe(false)
        touch(el, 'touchend')
        expect(drag(el, [100, 100], [250, 140]).defaultPrevented).toBe(false)
        expect(swipe.offset()).toBe(0)
        stop()
    })

    it('起点所在的滚动区没滚到顶时交给滚动', () => {
        const {el, swipe, stop} = setup()
        const list = document.createElement('div')
        list.style.overflowY = 'auto'
        Object.defineProperty(list, 'scrollHeight', {value: 800})
        Object.defineProperty(list, 'clientHeight', {value: 300})
        list.scrollTop = 50
        el.append(list)
        expect(drag(list, [100, 100], [100, 250]).defaultPrevented).toBe(false)
        expect(swipe.offset()).toBe(0)
        stop()
    })

    it('向上关闭时位移为负', () => {
        const {el, swipe, onDismiss, stop} = setup({direction: 'up'})
        drag(el, [100, 300], [100, 100])
        expect(swipe.offset()).toBe(-200)
        touch(el, 'touchend')
        expect(onDismiss).toHaveBeenCalledOnce()
        stop()
    })
})
