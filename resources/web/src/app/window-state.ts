/**
 * 窗口状态：尺寸、横竖屏、可视区高度（软键盘弹出时变小）、页面滚动位置
 * - App：尺寸变化时告诉原生
 * - 页面里嵌的 iframe 发来 {action: 'eeuiAppSendMessage', data} 时转给 App 原生
 */
import {computed, reactive, watch} from 'vue'
import {useEventListener, useWindowScroll, useWindowSize} from '@vueuse/core'
import {appSend} from '@/platform/app'

const size = useWindowSize()
const scroll = useWindowScroll()

export const windowState = reactive({
    width: size.width,
    height: size.height,
    /** 横屏：宽比高多出 50 以上（沿用旧版；有些设备 screen.orientation 宽高对调，不用它） */
    landscape: computed(() => size.width.value - size.height.value > 50),
    /** 竖屏：手机、窄窗口，主框架用移动端外壳 */
    portrait: computed(() => size.width.value - size.height.value <= 50),
    /** 可视区高度（软键盘弹出时比窗口矮） */
    viewportHeight: window.visualViewport?.height ?? window.innerHeight,
    scrollY: scroll.y,
})

if (window.visualViewport) {
    const viewport = window.visualViewport
    useEventListener(viewport, 'resize', () => {
        windowState.viewportHeight = viewport.height
    })
}

watch(() => [windowState.width, windowState.height], ([width, height]) => {
    appSend('windowSize', {width, height})
}, {immediate: true})

interface ForwardMessage {
    action?: unknown
    data?: unknown
}

useEventListener(window, 'message', ({data}: MessageEvent) => {
    let message: ForwardMessage | null = null
    try {
        message = typeof data === 'string' ? JSON.parse(data) : data
    } catch {
        return
    }
    if (message?.action !== 'eeuiAppSendMessage') {
        return
    }
    for (const item of Array.isArray(message.data) ? message.data : [message.data]) {
        if (item && typeof item === 'object' && typeof (item as {action?: unknown}).action === 'string') {
            const {action, ...payload} = item as {action: string}
            appSend(action, payload)
        }
    }
})
