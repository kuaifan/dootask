/**
 * 隐藏了系统标题栏的 Electron 窗口（Linux 保留系统标题栏，其他环境什么都不做）
 * - 页面加 titlebar-drag 类的地方空白处拖动窗口，按钮、输入框等照常点按（样式见 styles/ui.css）
 * - <html> 的 --titlebar-top：Windows 独立窗口系统按钮（最小化、最大化、关闭）的高度，抽屉、弹窗、通知等浮层据此避开右上角（--layer-top）
 * - center：顶栏内容的垂直中线离窗口顶部的距离，mac 红绿灯对齐这条线，Windows 系统按钮高为它的两倍（至少 32）；Windows 系统按钮的图标色跟主题
 *
 * 独立窗口（useWindowTitleBar，由页面顶栏调用）：
 * - 系统按钮占的宽度写到 <html> 的 --titlebar-left（mac 红绿灯）/ --titlebar-right（Windows），顶栏据此留空；mac 全屏时红绿灯隐藏，留空收回
 * - titleBarHidden：本窗口已隐藏系统标题栏（顶栏可按需换成更紧凑的样式）
 *
 * 主窗口（useMainWindowTitleBar，App 调用一次）：只有 mac 隐藏系统标题栏（Windows、Linux 保留），红绿灯放在窗口顶上 MAIN_TITLE_BAR_HEIGHT 高的一条里
 * - 横屏：红绿灯在侧栏顶上，侧栏顶部空白处拖动窗口
 * - 竖屏（移动端框架）：顶部安全区设为这条的高度（setSafeArea，应用也收到），所有页面、浮层、沉浸式应用整体下移，空出的一条拖动窗口
 * - mainTitleBar：红绿灯占的位置，未隐藏系统标题栏时为 null
 */
import {onScopeDispose, readonly, ref, shallowRef, watch, watchEffect} from 'vue'
import {electronInvoke, electronListen} from '@/platform/electron'
import {env} from '@/platform/env'
import {setSafeArea} from '@/platform/safe-area'
import {themeName} from '@/system/theme'
import {windowState} from './window-state'

interface TitleBarInsets {
    left: number
    right: number
    top: number
}

/** 主窗口放红绿灯的一条的高度 */
export const MAIN_TITLE_BAR_HEIGHT = 32

const hidden = ref(false)
export const titleBarHidden = readonly(hidden)

const mainInsets = shallowRef<TitleBarInsets | null>(null)
export const mainTitleBar = readonly(mainInsets)

function updateTitleBar(insets: TitleBarInsets | null | undefined, apply: (insets: TitleBarInsets) => void) {
    if (!insets) {
        return
    }
    const root = document.documentElement
    root.dataset['titlebar'] = ''
    root.style.setProperty('--titlebar-top', `${insets.top}px`)
    apply(insets)
}

function applySubWindowInsets(insets: TitleBarInsets) {
    hidden.value = true
    const root = document.documentElement
    root.style.setProperty('--titlebar-left', `${insets.left}px`)
    root.style.setProperty('--titlebar-right', `${insets.right}px`)
}

/** 让 Electron 按 center 摆放系统按钮，返回的位置（及之后进出全屏时推送的位置）交给 apply */
function bindTitleBar(center: () => number, apply: (insets: TitleBarInsets) => void) {
    const update = (insets: TitleBarInsets | null | undefined) => updateTitleBar(insets, apply)
    watch([center, themeName], async () => {
        const symbolColor = getComputedStyle(document.documentElement).getPropertyValue('--color-text-2').trim()
        update(await electronInvoke<TitleBarInsets | null>('windowTitleBar', {center: center(), symbolColor}))
    }, {immediate: true})
    onScopeDispose(electronListen<TitleBarInsets>('windowTitleBarInsets', update))
}

/**
 * 独立窗口挂载前预取系统标题栏状态，避免首帧先按普通窗口画完再跳成隐藏标题栏布局
 */
export async function initWindowTitleBar(): Promise<void> {
    if (!env.isSubWindow) {
        return
    }
    const symbolColor = getComputedStyle(document.documentElement).getPropertyValue('--color-text-2').trim()
    const insets = await electronInvoke<TitleBarInsets | null>('windowTitleBar', {center: 26, symbolColor}).catch(() => null)
    updateTitleBar(insets, applySubWindowInsets)
}

export function useWindowTitleBar(center: () => number): void {
    if (!env.isSubWindow) {
        return
    }
    bindTitleBar(center, applySubWindowInsets)
}

export function useMainWindowTitleBar(): void {
    if (!env.isMainWindow) {
        return
    }
    bindTitleBar(() => MAIN_TITLE_BAR_HEIGHT / 2, insets => {
        mainInsets.value = insets
    })
    watchEffect(() => {
        setSafeArea({top: mainInsets.value && windowState.portrait ? MAIN_TITLE_BAR_HEIGHT : 0, bottom: 0})
    })
}
