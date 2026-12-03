/**
 * App 应用窗口：App 给每个打开的应用一个独立 WebView（原生页，导航栏和胶囊由原生画），
 * 网页由启动脚本里的 window.__dootaskAppWindow 知道自己在里面（App 的 docs/microapp-window/plan.md）
 * - 网页 → 原生：window.SharedWebView.postMessage(JSON 字符串 {type, ...})
 * - 原生 → 网页：window.__appWindowReceive(message)
 * - 交给主页面的事（appWindowToMain）由原生转到主页面（shared-webview/app-window.ts），主页面经原生回消息
 * - 这里的 SharedWebView 是应用窗口的通道，不接共享 WebView 的壳（shared-webview/setup.ts）
 */
import {ref} from 'vue'
import type {MicroAppCapsuleMenu} from '@/microapp/menus'
import type {OverlayMode} from '@/microapp/overlay'
import type {ShellCommand} from '@/shell/commands'
import type {SelectKey, SelectOptions} from '@/user/select/items'
import {isApp} from './env'

/** 网页 → 原生 */
export interface AppWindowSends {
    /** 应用的胶囊菜单 */
    menus: {menus: MicroAppCapsuleMenu[]}
    /** 沉浸式胶囊的位置：离安全区下沿、右边的距离（已限制在页面里），原生动画移过去 */
    capsule: {top: number, right: number}
    /** 原生返回要不要交给网页（应用登记了 onNativeBack，或网页里开着弹层）：交给网页时发 nativeBack，iOS 关掉交互式返回手势；indicator 为 iOS 侧滑时画返回指示器 */
    nativeBack: {enabled: boolean, indicator: boolean}
    /** 原生返回交给网页后网页没有要处理的（弹层刚好关了、应用刚好注销了），由原生离开 */
    leave: Record<string, never>
    /** 应用是否还在加载：应用窗口里加载圈由原生显示 */
    loading: {loading: boolean}
    /** 关闭应用页（问过应用了，或应用自己 close()） */
    close: Record<string, never>
    /** 后台满了要挤掉这个应用，应用拦住了 */
    evictBlocked: Record<string, never>
    /** 交给主页面的事，原生加上应用入口（window）转给主页面 */
    main: {event: AppWindowMainEvent}
    /** 外部应用宿主层该怎么显示 */
    overlay: {mode: OverlayMode}
    /** 外部应用宿主层发给外部页面的协议消息 */
    hostMessage: {data: string}
}

/** 原生 → 网页 */
export interface AppWindowReceives {
    /** 胶囊里应用的菜单被点击 */
    menu: {value: string}
    /** 胶囊菜单「重新加载」：内部应用换新 iframe，停在当前所在的页（回首页由原生整页重载） */
    reload: Record<string, never>
    /** 原生返回（Android 返回键、iOS 侧滑、导航栏返回），只在发过 nativeBack enabled 时来：先关网页的弹层，再交给应用 */
    nativeBack: Record<string, never>
    /** 胶囊菜单「关闭应用」：问过应用（拦住时弹确认）后回 close */
    requestClose: Record<string, never>
    /** 后台满了要挤掉这个应用：问过应用（不弹确认）后回 close 或 evictBlocked */
    evict: Record<string, never>
    /** 休眠 / 唤醒：离开转到后台时休眠（断开 WebSocket、停轮询），恢复时唤醒 */
    hibernate: {value: boolean}
    /** 安全区变了（沉浸式整页铺满屏幕时才有），重新取 */
    safeArea: Record<string, never>
    /** 外部页面发给宿主层的协议消息 */
    appMessage: {data: string}
    /** 主页面开的原生选择会员页点了确定：本页走 beforeSubmit、更新值，回 userSelectSubmitted */
    userSelectSubmit: {id: string, call: number, keys: SelectKey[]}
    /** 主页面开的原生选择会员页关了（确定或取消） */
    userSelectClose: {id: string}
}

/** 原生发来的消息（主页面经原生发来的也是这些） */
export type AppWindowMessage = {[K in keyof AppWindowReceives]: {type: K} & AppWindowReceives[K]}[keyof AppWindowReceives]

/** 交给主页面的事（原生页只有主页面能开） */
export interface AppWindowMainEvents {
    /** 本页没登记的全局命令，在主页面执行 */
    command: {name: ShellCommand, arg: unknown}
    /** 打开原生页 */
    openNative: {name: string, params: Record<string, string | number>}
    /** 打开原生选择会员页：选项、已选值存在主页面，确定时经 userSelectSubmit 问本页 */
    userSelect: {id: string, options: SelectOptions, value: SelectKey[]}
    /** userSelectSubmit 的结果：false 时原生页不关 */
    userSelectSubmitted: {call: number, ok: boolean}
}

export type AppWindowMainEvent = {[K in keyof AppWindowMainEvents]: {type: K} & AppWindowMainEvents[K]}[keyof AppWindowMainEvents]

declare global {
    interface Window {
        __dootaskAppWindow?: {name: string}
        __appWindowReceive?: (message: AppWindowMessage) => void
    }
}

/** App 应用窗口里的应用入口（name），不在应用窗口里为空 */
export const appWindowName = isApp ? window.__dootaskAppWindow?.name ?? '' : ''

/** 是否在 App 应用窗口里 */
export const isAppWindow = !!appWindowName

const listeners = new Map<string, Set<(message: never) => void>>()

if (isAppWindow) {
    window.__appWindowReceive = message => {
        listeners.get(message?.type)?.forEach(listener => listener(message as never))
    }
}

export function appWindowSend<K extends keyof AppWindowSends>(type: K, ...[payload]: AppWindowSends[K] extends Record<string, never> ? [] : [AppWindowSends[K]]): void {
    if (isAppWindow) {
        window.SharedWebView?.postMessage(JSON.stringify({...payload, type}))
    }
}

/** 交给主页面 */
export function appWindowToMain(event: AppWindowMainEvent): void {
    appWindowSend('main', {event})
}

/** 收原生发来的消息，返回取消函数 */
export function onAppWindow<K extends keyof AppWindowReceives>(type: K, listener: (message: AppWindowReceives[K]) => void): () => void {
    const set = listeners.get(type) ?? new Set()
    listeners.set(type, set)
    set.add(listener)
    return () => set.delete(listener)
}

/** App 应用窗口休眠中（离开转到后台）：断开 WebSocket、窗口按未激活处理、应用收到不可见 */
export const appWindowHibernated = ref(false)

onAppWindow('hibernate', ({value}) => {
    appWindowHibernated.value = value
})
