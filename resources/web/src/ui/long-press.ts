/**
 * 触屏长按：按住 500ms、移动不超过 8px 触发；触发时 App 里轻震一下，触发后松手的那次点击不再传给元素
 * 只认触屏（鼠标用 contextmenu 右键），右键菜单类组件共用
 *
 * const press = createLongPress(point => openMenu(point))
 * <li @pointerdown="press.down" @pointermove="press.cancel" @pointerup="press.cancel" @pointercancel="press.cancel">
 */
import {useEventListener} from '@vueuse/core'
import {appHaptic} from '@/platform/app'

const LONG_PRESS_DELAY = 500
const LONG_PRESS_SLOP = 8

export interface LongPress {
    down(event: PointerEvent): void
    cancel(event: PointerEvent): void
}

export function createLongPress(onPress: (point: {x: number, y: number}, target: Element) => void): LongPress {
    let timer: ReturnType<typeof setTimeout> | undefined
    let start = {x: 0, y: 0}

    return {
        down(event) {
            clearTimeout(timer)
            if (event.pointerType !== 'touch') {
                return
            }
            const target = event.currentTarget as Element
            start = {x: event.clientX, y: event.clientY}
            timer = setTimeout(() => {
                appHaptic()
                onPress(start, target)
                const stopClick = useEventListener(window, 'click', (e: MouseEvent) => {
                    e.stopPropagation()
                    e.preventDefault()
                    stopClick()
                }, {capture: true})
                useEventListener(window, 'touchend', () => setTimeout(stopClick, 400), {once: true})
            }, LONG_PRESS_DELAY)
        },
        cancel(event) {
            if (event.type !== 'pointermove' || Math.hypot(event.clientX - start.x, event.clientY - start.y) > LONG_PRESS_SLOP) {
                clearTimeout(timer)
            }
        },
    }
}
