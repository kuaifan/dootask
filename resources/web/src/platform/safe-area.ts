/**
 * App 安全区：从原生取上下安全区，按 WebView 与屏幕的比例换算成 CSS 像素，覆盖 --safe-top / --safe-bottom
 * （页面没开 viewport-fit=cover，WebView 里 env(safe-area-inset-*) 取不到值）
 * - 在 App 首页 WebView 和应用窗口里取（原生子页面里另开的 WebView 由原生导航栏让出安全区）；
 *   应用窗口：沉浸式上下都有值，非沉浸式顶部在原生导航栏下为 0、只有底部；原生换了打开方式后发 safeArea 通知重取
 * - 首页原生偶尔返回 0（如切后台时），这时沿用上一次的值；应用窗口里 0 就是没有安全区
 * - 启动时、窗口尺寸变化（转屏）时、App 回到前台时（refreshSafeArea）更新，变了通知 onSafeAreaChange（转给应用）
 * - App 外由调用方给定（setSafeArea）：Electron 主窗口隐藏系统标题栏后竖屏时，顶上让出放红绿灯 / 系统按钮的一条（见 app/title-bar.ts）
 */
import {useEventListener} from '@vueuse/core'
import {appModule, isAppFirstPage, type AppSafeArea} from './app'
import {isAppWindow, onAppWindow} from './app-window'
import {isApp} from './env'

const last = {top: 0, bottom: 0}
const listeners = new Set<(area: {top: number, bottom: number}) => void>()

function enabled(): boolean {
    return isApp && (isAppWindow || isAppFirstPage())
}

/** 换算成 CSS 像素，保留两位小数；取不到比例时为 0 */
export function toCssInsets(result: Pick<AppSafeArea, 'top' | 'bottom' | 'height'>, outerHeight: number, previous = last): {top: number, bottom: number} {
    const proportion = result.height / outerHeight
    if (!(proportion > 0)) {
        return {...previous}
    }
    const convert = (value: number, fallback: number) => value ? Math.round(value / proportion * 100) / 100 : fallback
    return {top: convert(result.top, previous.top), bottom: convert(result.bottom, previous.bottom)}
}

/** 当前上下安全区（CSS 像素，App 首页和应用窗口外为 0），给应用读取 */
export function safeArea(): {top: number, bottom: number} {
    return {...last}
}

function sync() {
    appModule('eeui')?.getSafeAreaInsets(result => {
        if (result.status !== 'success') {
            return
        }
        setSafeArea(isAppWindow ? toCssInsets(result, window.outerHeight, {top: 0, bottom: 0}) : toCssInsets(result, window.outerHeight))
    })
}

/** 设置上下安全区（CSS 像素）：写到 --safe-top / --safe-bottom，变了通知应用 */
export function setSafeArea(next: {top: number, bottom: number}): void {
    if (next.top === last.top && next.bottom === last.bottom) {
        return
    }
    Object.assign(last, next)
    const style = document.documentElement.style
    style.setProperty('--safe-top', `${last.top}px`)
    style.setProperty('--safe-bottom', `${last.bottom}px`)
    listeners.forEach(listener => listener(safeArea()))
}

/** 安全区变了，返回取消函数 */
export function onSafeAreaChange(listener: (area: {top: number, bottom: number}) => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

export function setupSafeArea(): void {
    if (!enabled()) {
        return
    }
    sync()
    useEventListener(window, 'resize', sync)
    if (isAppWindow) {
        onAppWindow('safeArea', sync)
    }
}

/** 重新取安全区（App 回到前台时：在后台转屏、切换全面屏手势后要重取） */
export function refreshSafeArea(): void {
    if (enabled()) {
        sync()
    }
}
