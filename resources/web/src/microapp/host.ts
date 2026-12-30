/**
 * 应用窗口的运行时：打开、关闭（含 before_close 询问）、保活、后台、弹出、外部打开、重启、版本门槛、打开方式
 * - 一个页面只有一个容器（主框架里为 embed，/single/apps/:name 为 popout），状态放在模块里
 * - 所有窗口都是 iframe，按协议第 2 版通信（MicroAppFrame 建会话后登记 FrameHandle，这里经它推送事件、询问关闭）
 * - App 主页面不渲染应用：交给原生应用页（每个应用一个独立 WebView，加载 /single/apps/:name，即 App 应用窗口，见 platform/app-window.ts）
 * - 呈现位置（placementOf）：独立窗口（含 App 应用窗口）铺满（full）；移动网页一律整页（推入页面栈）；
 *   网页端 page 是主内容区的路由页（/manage/apps/:id/:key），window 是浮动窗口（MicroAppWindow，可同时开多个）
 * - 路由页：地址决定显示哪个应用（MicroAppHost 把路由变化交给 syncRoute），离开后保留内容，侧栏「已打开的应用」可以切回
 * - 临时页面（transient，入口不在任何菜单里，如 OKR 详情）：离开就关，不进「已打开的应用」和最近打开
 * - 三个动作（contract 第 4.5.1 节）：
 *   - 返回（移动网页的浏览器返回、左边缘右滑，桌面窗口 Esc）：应用登记了 onNativeBack 时发 native_back 给应用（带 source：escape / back），否则离开
 *   - 离开（胶囊 ×、跳到别的页面、返回）：不问应用，一定走得了。桌面端整页回到之前的页面、窗口隐藏，都留在「已打开的应用」里；
 *     移动网页转到后台（parked，页面栈把那一层停放起来），从应用中心等入口再打开时原样放回（没有悬浮球）
 *   - 关闭：requestClose 问过应用（拦住时弹确认）再关；应用自己 close()、加载失败的关闭直接关（destroyMicroApp）
 * - 不显示的应用最多留 MAX_BACKGROUND 个：离开后超出时从最早的开始问（不弹确认），拦住的留下（trimBackground），不挡离开
 * - 打开方式按应用记住（preferences.ts，只有桌面端），打开时套用；胶囊里切换后按新方式重新打开
 * - 每次显示记进最近打开（switcher.ts，胶囊「···」顶部的应用条用），临时页面不记
 * - 关闭最前面的应用：窗口本身在浮层栈里（返回手势、Esc、Cmd+W 先关最上层），其他调用方（AI 助手的 close_app）用 closeLastApp
 */
import {reactive, watch} from 'vue'
import type {RouteLocationNormalized, RouteLocationNormalizedLoaded, RouteLocationRaw} from 'vue-router'
import {post} from '@/api/client'
import {onWindowClose} from '@/app/electron-shell'
import {alertApiError} from '@/api/feedback'
import {canGoBack, goBack, goForward, HISTORY_LIMIT, onForwardBackBlocked, replaceBack} from '@/app/navigation'
import {openWindow} from '@/app/open'
import {router} from '@/app/router'
import {windowState} from '@/app/window-state'
import {$L, languageName} from '@/i18n'
import {appWindowSend, appWindowToMain, isAppWindow, onAppWindow} from '@/platform/app-window'
import {electronBroadcast, electronListen, electronSend} from '@/platform/electron'
import {env, isApp, isElectron} from '@/platform/env'
import {onSafeAreaChange, safeArea} from '@/platform/safe-area'
import {apiUrl} from '@/platform/url'
import {shellOpenMicroApp} from '@/shared-webview/shell'
import {back, onBackHandler} from '@/shell/back'
import {registerCommand} from '@/shell/commands'
import {runAppCommand} from '@/shell/main-command'
import {idbGet, idbSet} from '@/storage/idb'
import {useSystemStore} from '@/system/settings'
import {themeName} from '@/system/theme'
import {dialog} from '@/ui/dialog'
import {hasLayer} from '@/ui/layer/stack'
import {useUserStore} from '@/user/store'
import {dropAppToken} from './app-token'
import {useAppBadgeStore} from './badges'
import {closeAllowed} from './close-ask'
import {backgroundColor, buildConfig, pushCachedApp, type MicroAppConfig, type MicroAppOpenRequest, type MicroAppQuery, type MicroAppWindowType} from './config'
import type {CapsuleRect, HostWindowControl, NativeBackOptions} from './host-api'
import {menuName, type MicroAppCapsuleMenu, type MicroAppCapsulePosition, type MicroAppCapsuleScene, type MicroAppPresentation} from './menus'
import {preferredPresentation, savePresentation} from './preferences'
import {HostError} from './protocol'
import {AI_APP_ID, APPSTORE_APP_ID, onMicroAppsChanged, useMicroAppStore} from './store'
import {recordRecentApp} from './switcher'
import {appWindowSettings} from './window-settings'

declare module '@/storage/idb' {
    interface IdbSchema {
        /** 弹出成独立窗口的应用配置，/single/apps/:name 按 name 取 */
        cacheMicroApps: MicroAppConfig[]
    }
}

export interface MicroAppInstance extends MicroAppConfig {
    /** 正在显示（路由页：地址就是这个应用） */
    isOpen: boolean
    lastOpenAt: number
    /** 不显示时仍保留内容（离开的路由页、离开的窗口） */
    alive: boolean
    /** 移动网页：离开后转到后台（页面栈停放着那一层） */
    parked: boolean
}

/** 呈现位置，见文件头 */
export type MicroAppPlacement = 'full' | 'page' | 'window'

/** 路由页的路由名（app/router.ts） */
export const APP_ROUTE = 'manage-apps'

/** MicroAppFrame 握手后登记的通道 */
export interface FrameHandle {
    emit: (name: string, data?: unknown) => void
    /** 需要应用回复的事件；没握手、会话结束时为 undefined */
    ask: (name: string, data?: unknown) => Promise<unknown>
}

/** 不显示但保留着的应用最多几个（软上限，见 trimBackground）：桌面端离开的路由页、窗口，移动网页转到后台的 */
const MAX_BACKGROUND = 5
/** 切换打开方式最多等多久（新方式没打开出来时不再占着列表） */
const SWITCH_TIMEOUT = 3000
/** 关闭动画时长：这段时间里仍渲染 */
const CLOSE_DURATION = 300
/** 胶囊尺寸（和 MicroAppSurface 的样式一致） */
export const CAPSULE_SIZE = {width: 85, height: 30}

export const microAppState = reactive({
    apps: [] as MicroAppInstance[],
    loadings: [] as string[],
    closings: [] as string[],
    /** 正在切换打开方式的应用：先销毁再按新方式打开，这段时间仍留在「已打开的应用」里，列表不闪 */
    switchings: [] as string[],
    /** name → 加载失败的 HTTP 状态码（原生加载错误、握手超时为 0） */
    loadErrors: {} as Record<string, number>,
    /** name → 重试次数，变化时重新挂载 iframe */
    reloadNonce: {} as Record<string, number>,
    windowType: 'embed' as MicroAppWindowType,
})

/** 每个窗口最近一次打开的配置（重启、App 页面栈恢复用） */
const backups = new Map<string, MicroAppConfig>()
/** 路由页的地址（完整路径），地址变了（如 query 不同）要重新打开 */
const pagePaths = new Map<string, string>()
/** 应用 iframe 的窗口（MicroAppFrame 登记）：移动网页离开时数应用在浏览器历史里加了几步 */
const frameWindows = new Map<string, () => Window | null | undefined>()
/** 重新加载时应用所在的页（见 reloadMicroApp） */
const reloadUrls = new Map<string, string>()
/**
 * 路由页显示时记下的历史位置：iframe 自己的位置（同源且浏览器支持 Navigation API 时能读到）和浏览器历史总长
 * iframe 里换页会加进浏览器历史，后退一步只退应用里的页，离开时要一次退过这些步
 */
const pageHistoryBase = new Map<string, {index: number | null, length: number}>()
/** 最近一次不是应用的主框架地址：关掉正在显示的路由页时回到这里 */
let returnPath = ''
const frames = new Map<string, FrameHandle>()
/** 应用登记了 onBeforeClose 的窗口 */
const beforeCloseApps = new Set<string>()
/** 应用登记了 onNativeBack 的窗口 → 侧滑时画不画返回指示器（响应式：App 应用窗口同步给原生，移动网页禁止页面栈侧滑） */
const nativeBackApps = reactive(new Map<string, boolean>())
/** 正在询问能否关闭的窗口：再次请求关闭时直接关 */
const askingClose = new Set<string>()
/** 移动网页：接下来这次后退是胶囊 ×（离开）还是关闭，不是返回（见 guardMobileBack） */
let backIntent: 'leave' | 'close' | null = null

function clone<T>(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
}

export function findApp(name: string): MicroAppInstance | undefined {
    return microAppState.apps.find(app => app.name === name)
}

export function setWindowType(windowType: MicroAppWindowType): void {
    microAppState.windowType = windowType
}

/** 移动网页（竖屏、不在 App 里） */
export function isMobileWeb(): boolean {
    return windowState.portrait && !isApp
}

/** 呈现位置：独立窗口、App 里铺满（App 主页面不渲染应用，见 showMicroApp）；移动网页一律整页 */
export function placementOf(app: Pick<MicroAppConfig, 'presentation'>): MicroAppPlacement {
    if (microAppState.windowType === 'popout' || isApp) {
        return 'full'
    }
    return windowState.portrait ? 'page' : app.presentation
}

/** 窗口贴着屏幕的上下边缘，要让出安全区 */
export function safeEdges(app: Pick<MicroAppConfig, 'presentation'>): {top: boolean, bottom: boolean} {
    const placement = placementOf(app)
    const edge = placement === 'full' || (placement === 'page' && windowState.portrait)
    return {top: edge, bottom: edge}
}

/** 路由页的地址 */
function pageLocation(app: Pick<MicroAppConfig, 'id' | 'key' | 'query'>): RouteLocationRaw {
    const query = Object.fromEntries(Object.entries(app.query).map(([key, value]) => [key, String(value)]))
    return {name: APP_ROUTE, params: {id: app.id, key: app.key}, query}
}

/** 路由页地址对应的应用入口 */
function routeAppName(route: Pick<RouteLocationNormalized, 'name' | 'params'>): string | null {
    return route.name === APP_ROUTE ? menuName(String(route.params['id']), String(route.params['key'])) : null
}

/** 正在显示的路由页 */
function displayedPage(): string | null {
    return routeAppName(router.currentRoute.value)
}

function isDisplayedPage(name: string): boolean {
    return displayedPage() === name && findApp(name)?.isOpen === true
}

/** 离开正在显示的路由页：移动网页出栈，网页端回到最近一次不是应用的页面 */
async function leavePage(): Promise<void> {
    if (windowState.portrait) {
        goBack()
        return
    }
    await router.push(returnPath || {name: 'manage-dashboard'}).catch(() => {})
}

/** 能否弹出成独立窗口：主框架里的窗口，Electron 只在主窗口，App 和移动网页里没有 */
export function canPopout(app: MicroAppConfig): boolean {
    return app.popout && microAppState.windowType === 'embed' && (isElectron ? env.isMainWindow : !isApp && !windowState.portrait)
}

export function setFrameHandle(name: string, handle: FrameHandle | null): void {
    if (handle) {
        frames.set(name, handle)
    } else {
        frames.delete(name)
        beforeCloseApps.delete(name)
        nativeBackApps.delete(name)
    }
}

function toggle(set: Set<string>, name: string, enabled: boolean): void {
    if (enabled) {
        set.add(name)
    } else {
        set.delete(name)
    }
}

/** 应用登记了 onNativeBack（返回交给应用） */
export function nativeBackRegistered(name: string): boolean {
    return nativeBackApps.has(name)
}

/** 应用登记了 onNativeBack 且要侧滑时画返回指示器 */
export function nativeBackIndicator(name: string): boolean {
    return nativeBackApps.get(name) === true
}

function setNativeBack(name: string, options: NativeBackOptions | null): void {
    if (options) {
        nativeBackApps.set(name, options.indicator)
    } else {
        nativeBackApps.delete(name)
    }
}

/** 返回（桌面浮动窗口的 Esc）：应用登记了 onNativeBack 时交给应用，否则离开 */
export function backMicroApp(name: string): void {
    if (nativeBackApps.has(name)) {
        emitNativeBack(name, 'escape')
    } else {
        void leaveMicroApp(name)
    }
}

/** 返回从哪来：escape 是电脑上按 Esc，back 是返回键、侧滑、浏览器返回、导航栏返回 */
export type NativeBackSource = 'escape' | 'back'

/** 原生返回交给应用，带上来源（应用可以只让 Esc 关弹层、不退页面） */
export function emitNativeBack(name: string, source: NativeBackSource): void {
    frames.get(name)?.emit('native_back', {source})
}

/** 焦点在主程序的输入框、可编辑区域里，Esc 留给输入本身 */
export function typingInHost(event: KeyboardEvent): boolean {
    const target = event.target
    return target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))
}

/**
 * 桌面 Esc 交给整页、铺满的应用（MicroAppHost 登记一次）：主程序没开弹层（窗口也是弹层，由窗口自己处理）、
 * 焦点不在输入框里时，应用登记了 onNativeBack 就发 native_back，没登记不做任何事
 * 焦点在应用里时，应用没处理的 Esc 由 SDK 转来（sdk.escape），同样走这里
 */
export function listenPageEscape(): () => void {
    const onKeydown = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || event.defaultPrevented || hasLayer() || typingInHost(event)) {
            return
        }
        const app = microAppState.apps.find(item => item.isOpen && placementOf(item) !== 'window')
        if (app && nativeBackApps.has(app.name)) {
            event.preventDefault()
            emitNativeBack(app.name, 'escape')
        }
    }
    window.addEventListener('keydown', onKeydown)
    return () => window.removeEventListener('keydown', onKeydown)
}

/** 推送事件给所有握手过的窗口 */
export function broadcastEvent(name: string, data?: unknown): void {
    frames.forEach(frame => frame.emit(name, data))
}

// 安全区变了（转屏）告诉应用，沉浸式应用跟着让位
onSafeAreaChange(area => broadcastEvent('safe_area', area))

function markLoading(name: string): void {
    delete microAppState.loadErrors[name]
    if (!microAppState.loadings.includes(name)) {
        microAppState.loadings.push(name)
    }
}

export function finishLoading(name: string): void {
    microAppState.loadings = microAppState.loadings.filter(item => item !== name)
}

export function setLoadError(name: string, status: number): void {
    finishLoading(name)
    microAppState.loadErrors[name] = status
}

/** 重新挂载 iframe（重试、重启） */
function remount(name: string): void {
    capsuleOverrides.delete(name)
    markLoading(name)
    microAppState.reloadNonce[name] = (microAppState.reloadNonce[name] ?? 0) + 1
}

export function retryApp(name: string): void {
    remount(name)
}

/** 不显示但保留着的应用（见 MAX_BACKGROUND），最早的在前 */
function backgroundApps(except?: string): MicroAppInstance[] {
    const list = windowState.portrait
        ? microAppState.apps.filter(app => app.parked)
        : microAppState.apps.filter(app => app.alive && !app.isOpen)
    return list.filter(app => app.name !== except).sort((a, b) => a.lastOpenAt - b.lastOpenAt)
}

/** 离开后超过上限：从最早的开始问（不弹确认），拦住的留下；刚离开的（except）不动 */
async function trimBackground(except: string): Promise<void> {
    for (const app of backgroundApps(except)) {
        if (backgroundApps().length <= MAX_BACKGROUND) {
            return
        }
        if (await askClose(app.name, false)) {
            closeMicroApp(app.name, true)
        }
    }
}

/** 直接关闭（不询问）；destroy 时不保留内容 */
export function closeMicroApp(name: string, destroy = false): void {
    const app = findApp(name)
    if (!app || (!app.isOpen && !destroy)) {
        return
    }
    finishLoading(name)
    delete microAppState.loadErrors[name]
    if (app.isOpen) {
        microAppState.closings.push(name)
        setTimeout(() => {
            microAppState.closings = microAppState.closings.filter(item => item !== name)
        }, CLOSE_DURATION)
    }
    app.isOpen = false
    app.alive = !destroy && keepsAlive(app)
    if (destroy) {
        app.parked = false
        pagePaths.delete(name)
        pageHistoryBase.delete(name)
    } else if (!windowState.portrait) {
        void trimBackground(name)
    }
}

/** 关闭并销毁所有窗口（退出登录） */
export function destroyAllMicroApps(): void {
    microAppState.apps.forEach(app => closeMicroApp(app.name, true))
}

/**
 * 应用登记了 onBeforeClose 时先问它（contract 第 4.5.2 节）：confirm 时拦住了弹确认，否则拦住就不关；
 * 询问没结束又请求关闭时直接关
 */
async function askClose(name: string, confirm: boolean): Promise<boolean> {
    const frame = frames.get(name)
    if (!frame || !beforeCloseApps.has(name) || askingClose.has(name)) {
        return true
    }
    askingClose.add(name)
    try {
        return await closeAllowed(() => frame.ask('before_close'), confirm)
    } finally {
        askingClose.delete(name)
    }
}

/** 询问后关闭（侧栏「已打开的应用」的关闭、胶囊菜单「关闭应用」、独立窗口的 ×） */
export async function requestClose(name: string): Promise<void> {
    if (await askClose(name, true)) {
        await destroyMicroApp(name)
    }
}

/**
 * 直接关闭并销毁（应用 close()、加载失败的关闭、问过之后）：Electron 子窗口里销毁窗口，App 应用窗口里关闭应用页；
 * 正在显示的路由页先离开（移动网页出栈，页面卸载时销毁）
 */
export async function destroyMicroApp(name: string): Promise<void> {
    if (findApp(name)?.id === APPSTORE_APP_ID) {
        // 应用商店里可能装 / 卸了应用
        void useMicroAppStore().refresh()
    }
    if (env.isSubWindow) {
        electronSend('windowDestroy')
        return
    }
    if (isAppWindow) {
        appWindowSend('close')
        return
    }
    if (isDisplayedPage(name)) {
        if (isMobileWeb()) {
            backIntent = 'close'
            backOutOfPage(name)
            return
        }
        await leavePage()
    }
    closeMicroApp(name, true)
}

/**
 * 离开（胶囊 ×、没登记 onNativeBack 时的窗口 Esc）：不问应用
 * - 移动网页：转到后台（后退由 guardMobileBack 处理）
 * - 桌面端：整页回到之前的页面，窗口隐藏（closeMicroApp 里处理上限）
 */
export async function leaveMicroApp(name: string): Promise<void> {
    const app = findApp(name)
    if (!app?.isOpen) {
        return
    }
    if (isMobileWeb()) {
        if (isDisplayedPage(name)) {
            backIntent = 'leave'
            backOutOfPage(name)
        }
        return
    }
    if (isDisplayedPage(name)) {
        await leavePage()
    } else {
        closeMicroApp(name)
    }
}

/** 这次导航是浏览器历史后退一步（popstate 时 history.state 已是目标的） */
export function setFrameWindow(name: string, get: (() => Window | null | undefined) | null): void {
    if (get) {
        frameWindows.set(name, get)
    } else {
        frameWindows.delete(name)
    }
}

/** iframe 在自己历史里的位置；跨域、浏览器不支持时为 null */
function frameHistoryIndex(name: string): number | null {
    try {
        const win = frameWindows.get(name)?.() as (Window & {navigation?: {currentEntry: {index: number} | null}}) | null | undefined
        return win?.navigation?.currentEntry?.index ?? null
    } catch {
        return null
    }
}

/** 路由页显示了：记下历史位置（iframe 还没建时从 0 算起） */
function markPageHistory(name: string): void {
    pageHistoryBase.set(name, {index: frameWindows.has(name) ? frameHistoryIndex(name) : 0, length: window.history.length})
}

/**
 * 移动网页离开路由页：一次退过应用在历史里加的步数，回到进应用之前的页
 * 读得到 iframe 位置时按位置差算；读不到按历史总长的增量算（应用里只前进时准确）
 * 应用是直接打开的（刷新、链接，下面没有页）时替换成仪表盘：不能用 goBack 回 `/`，它不在主框架里，页面栈会连同停放着的应用一起卸载
 */
function backOutOfPage(name: string): void {
    if (!canGoBack()) {
        replaceBack({name: 'manage-dashboard'})
        return
    }
    const base = pageHistoryBase.get(name)
    const index = frameHistoryIndex(name)
    const added = !base ? 0 : index !== null && base.index !== null ? index - base.index : window.history.length - base.length
    if (added > 0) {
        router.go(-(added + 1))
    } else {
        goBack()
    }
}

function isHistoryBack(to: RouteLocationNormalized, from: RouteLocationNormalized): boolean {
    const state = window.history.state as {current?: unknown, forward?: unknown} | null
    return state?.current === to.fullPath && state.forward === from.fullPath
}

/**
 * 当前路由页的微应用 iframe 是否可能已在浏览器历史里新增记录（用来阻止 goForward 误转 router.back()）：
 * - 同源且支持 Navigation API：直接比对当前 entry.index 与进入时的基准（不受顶层 history.length 50 上限影响）；
 *   iframe 自身也达上限（>= HISTORY_LIMIT - 1）时保守视为可能已跳转
 * - 跨域或不支持 Navigation API：顶层 history.length 达到上限时无法判断是否增长，保守拦截；
 *   未达上限时交由 navigation.ts 的 historyLength 对比兜底
 */
export function isPageHistoryUncertain(
    baseIndex: number | null | undefined,
    currentIndex: number | null,
    historyLength: number,
): boolean {
    if (currentIndex !== null && baseIndex != null) {
        return currentIndex !== baseIndex || currentIndex >= HISTORY_LIMIT - 1
    }
    return historyLength >= HISTORY_LIMIT
}

/**
 * 移动网页离开正在显示的应用（MicroAppHost 登记一次）：
 * - 关闭：放行，页面卸载时销毁
 * - 返回（浏览器返回、左边缘右滑）且应用登记了 onNativeBack：不离开，发 native_back 给应用
 * - 其余（返回、胶囊 ×）：转到后台，超出上限时挤掉最早的（trimBackground）
 * - 同时登记 goForward 后退拦截：当前应用 iframe 已跳转或无法确认未跳转时照常前进
 * 跳到别的页面（前进）不算离开，应用留在页面栈下面
 */
export function guardMobileBack(): () => void {
    const stopBeforeEach = router.beforeEach(async (to, from) => {
        const intent = backIntent
        backIntent = null
        const name = routeAppName(from)
        const app = name ? findApp(name) : undefined
        if (!isMobileWeb() || !name || !app?.isOpen || pagePaths.get(name) !== from.fullPath || intent === 'close') {
            return true
        }
        if (!intent && !isHistoryBack(to, from)) {
            return true
        }
        if (!intent && nativeBackApps.has(name)) {
            emitNativeBack(name, 'back')
            return false
        }
        if (microAppState.loadErrors[name] !== undefined || app.transient) {
            // 加载失败的、临时页面不留在后台
            return true
        }
        app.parked = true
        void trimBackground(name)
        return true
    })
    const stopForwardBack = onForwardBackBlocked(() => {
        const name = displayedPage()
        if (!name) {
            return false
        }
        return isPageHistoryUncertain(pageHistoryBase.get(name)?.index, frameHistoryIndex(name), window.history.length)
    })
    return () => {
        stopBeforeEach()
        stopForwardBack()
    }
}

/** 页面栈要停放的页面：转到后台的应用（地址就是它的路由页） */
export function isParkedPage(route: Pick<RouteLocationNormalized, 'name' | 'params' | 'fullPath'>): boolean {
    const name = routeAppName(route)
    return !!name && findApp(name)?.parked === true && pagePaths.get(name) === route.fullPath
}

/** 路由页由这个页面渲染（页面栈里同一应用可能停放着旧地址的一层） */
export function ownsPage(name: string, fullPath: string): boolean {
    return pagePaths.get(name) === fullPath
}

/** 最前面打开的应用（最近一次打开的） */
export function frontmostApp(): MicroAppInstance | undefined {
    return microAppState.apps.filter(item => item.isOpen).sort((a, b) => a.lastOpenAt - b.lastOpenAt).at(-1)
}

/** 当前正处于最前端的微应用 ID（兼容桌面浮动窗口与整页路由） */
export function currentMicroAppId(route: {name?: unknown, params: Record<string, unknown>}): string {
    return frontmostApp()?.id ?? (route.name === APP_ROUTE ? String(route.params['id'] ?? '') : '')
}

/**
 * Electron 子窗口（独立窗口）关闭前（关闭按钮、⌘ / Ctrl+W）：应用登记了 onBeforeClose 时接手，问过再销毁窗口（MicroAppHost 登记）
 * 询问没结束时再关一次直接关
 */
export function guardWindowClose(): () => void {
    return onWindowClose(() => {
        const app = frontmostApp()
        if (!app || !beforeCloseApps.has(app.name) || askingClose.has(app.name)) {
            return false
        }
        void requestClose(app.name)
        return true
    })
}

/** 关闭最前面打开的应用（询问后） */
export function closeLastApp(): void {
    const app = frontmostApp()
    if (app) {
        void requestClose(app.name)
    }
}

/** 配置存进缓存（独立窗口按 name 读取）；返回地址和上次缓存的是否不同 */
async function cacheConfig(config: MicroAppConfig): Promise<boolean> {
    const list = await idbGet('cacheMicroApps') ?? []
    const changed = list.findLast(item => item.name === config.name)?.url !== config.url
    await idbSet('cacheMicroApps', pushCachedApp(list, clone(config)))
    return changed
}

/** 弹出成独立窗口（/single/apps/:name）：同一入口只开一个窗口，地址变了重新加载 */
async function openPopout(config: MicroAppConfig): Promise<void> {
    const force = await cacheConfig(config)
    openWindow(apiUrl(`../single/apps/${encodeURIComponent(config.name)}`), {name: `single-apps-${config.name}`, force, title: config.title || ' '})
}

/**
 * 浏览器新标签打开接了 SDK 的 external：先签发 launch_code，和主程序地址一起拼在地址上（contract 第 3.4 节），
 * 页面里的 SDK 把它交给桥接页（/bridge）换令牌
 * - 先同步开出空白标签再跳转：签发是异步的，之后再开会被浏览器当成弹窗拦掉；断开 opener，页面拿不到主程序窗口
 */
async function openLaunchTab(config: MicroAppConfig): Promise<void> {
    const tab = window.open('', '_blank')
    if (!tab) {
        return
    }
    tab.opener = null
    try {
        const {data} = await post<{code: string}>('apps/launch', {appid: config.id, key: config.key, url: config.url, theme: themeName.value, language: languageName})
        const url = new URL(config.url)
        url.searchParams.set('dootask_launch', data.code)
        url.searchParams.set('dootask_origin', new URL(apiUrl('../')).origin)
        tab.location.href = url.href
    } catch (error) {
        tab.close()
        alertApiError(error)
    }
}

/**
 * external：Electron 应用窗口标签（注入通道，宿主页 /single/apps-inject/:name 从缓存读配置）、
 * 浏览器新标签（桥接）；管理员自定义的菜单不接 SDK，直接打开（App 里都交给原生应用页，见 openAppPage）
 */
async function openExternalApp(config: MicroAppConfig): Promise<void> {
    if (isElectron && config.sdk) {
        const force = await cacheConfig(config)
        openWindow(config.url, {
            name: `external-apps-${config.name}`,
            force,
            title: config.title || ' ',
            inject: {hostUrl: apiUrl(`../single/apps-inject/${encodeURIComponent(config.name)}`), origins: config.origins},
        })
        return
    }
    if (!isElectron && config.sdk) {
        await openLaunchTab(config)
        return
    }
    openWindow(config.url, {title: config.title || ' '})
}

/** App 主页面：打开过的应用页配置（showMicroApp 时记下的） */
export function appPageConfig(name: string): MicroAppConfig | undefined {
    return backups.get(name)
}

/** App 主页面：配置存进缓存（应用 WebView 里的网页按 name 读），交给原生打开应用页 */
async function openAppPage(config: MicroAppConfig): Promise<void> {
    await cacheConfig(config)
    shellOpenMicroApp({
        name: config.name,
        title: config.title,
        url: config.url,
        icon: useMicroAppStore().menus.find(menu => menu.name === config.name)?.icon ?? '',
        external: config.external,
        sdk: config.sdk,
        origins: config.origins,
        immersive: config.chrome === 'immersive',
        transient: config.transient,
        // 胶囊一出现就在应用要的位置（App 只有手机场景）
        ...config.chrome === 'immersive' ? {capsule: {...config.capsulePosition?.mobile}} : {},
        // 没配背景色时留空，原生用自己的默认底色（不能给 transparent，会透出原生页面栈的灰底）
        background: config.background
            ? {light: backgroundColor(config.background, false), dark: backgroundColor(config.background, true)}
            : {light: '', dark: ''},
    })
}

/** 放进容器：同名的复用，地址变了或没保留内容时重新加载 */
function upsertApp(config: MicroAppConfig): MicroAppInstance {
    const app = findApp(config.name)
    if (app) {
        const reuse = app.url === config.url && (app.isOpen || app.alive)
        Object.assign(app, config)
        if (!reuse) {
            remount(app.name)
        }
        return app
    }
    microAppState.apps.push({...config, isOpen: false, lastOpenAt: 0, alive: false, parked: false})
    markLoading(config.name)
    return microAppState.apps.at(-1)!
}

/**
 * 不显示时保留内容：独立窗口铺满的不用留；临时页面不留，只有移动网页压在页面栈里时留着（退出那一层时不转后台，随层销毁）
 */
function keepsAlive(app: MicroAppInstance): boolean {
    return placementOf(app) !== 'full' && (!app.transient || windowState.portrait)
}

function activate(app: MicroAppInstance): void {
    endSwitching(app.name)
    app.isOpen = true
    app.parked = false
    app.alive = keepsAlive(app)
    app.lastOpenAt = Date.now()
}

/**
 * 显示窗口：App 主页面交给原生应用页，external 外部打开，其余在容器里打开
 * 路由页先跳到它的地址（syncRoute 再显示），已经在这个地址上（刷新、后退回来）直接显示；窗口已开着时提到最前
 */
export async function showMicroApp(input: MicroAppConfig): Promise<void> {
    const config = clone(input)
    backups.set(config.name, clone(config))
    if (!config.transient) {
        recordRecentApp(config.name)
    }

    if (config.badge_clear_on_open) {
        useAppBadgeStore().clearOnOpen(config.id, config.key)
    }
    if (isApp && !isAppWindow) {
        await openAppPage(config)
        return
    }
    if (config.external) {
        await openExternalApp(config)
        return
    }

    const app = upsertApp(config)
    const placement = placementOf(app)
    if (placement === 'page') {
        const path = router.resolve(pageLocation(app)).fullPath
        pagePaths.set(app.name, path)
        if (router.currentRoute.value.fullPath === path) {
            activate(app)
        } else {
            goForward(path)
        }
        return
    }
    // 先渲染出来再打开，播放进场动画
    await new Promise(resolve => requestAnimationFrame(resolve))
    activate(app)
}

/**
 * 主框架的地址变了（MicroAppHost 调用）：地址不是应用的，隐藏正在显示的路由页；是应用的，显示它，
 * 关闭过或地址不同（刷新、后退回来、地址栏输入）时按地址重新打开（按整页打开，不套用记住的方式）
 */
export function syncRoute(route: RouteLocationNormalizedLoaded): void {
    const name = routeAppName(route)
    microAppState.apps.filter(app => app.isOpen && app.name !== name && placementOf(app) === 'page').forEach(app => closeMicroApp(app.name))
    if (!name) {
        returnPath = route.fullPath
        return
    }
    markPageHistory(name)
    const app = findApp(name)
    if (app && pagePaths.get(name) === route.fullPath) {
        if (!app.isOpen && !app.alive) {
            // 关掉过，重新加载
            markLoading(name)
        }
        activate(app)
        return
    }
    const query = Object.fromEntries(Object.entries(route.query).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
    void openMicroApp({id: String(route.params['id']), key: String(route.params['key']), query}, true)
}

/** 版本低于主程序门槛：提示更新，管理员可以直接去应用商店 */
async function versionBlocked(id: string, title: string): Promise<boolean> {
    const store = useMicroAppStore()
    const required = store.requiredVersion(id)
    if (!required) {
        return false
    }
    const content = $L('「(*)」版本过低，需要更新到 (*) 或以上才能使用。', title, required)
    if (!useUserStore().isAdmin || !store.ids.includes(APPSTORE_APP_ID)) {
        void dialog.warning({title: $L('需要更新应用'), content: `${content}${$L('请联系管理员更新应用。')}`})
        return true
    }
    if (await dialog.confirm({title: $L('需要更新应用'), content, okText: $L('前往应用商店')})) {
        await openMicroApp({id: APPSTORE_APP_ID})
    }
    return true
}

/**
 * 打开应用窗口（所有入口的统一出口）：校验、找入口、拼地址、套用记住的打开方式后显示
 * 未安装、入口不存在时提示；AI 应用还要求 AI 可见；版本低于门槛时提示更新
 * fromRoute：按路由页的地址打开（只按整页打开）；打不开时离开这个地址
 */
export async function openMicroApp(request: MicroAppOpenRequest | unknown, fromRoute = false): Promise<void> {
    if (fromRoute && useMicroAppStore().ids.length === 0) {
        // 没有缓存的应用列表（首次打开就是应用地址）
        await useMicroAppStore().refresh()
    }
    const config = await resolveApp(request)
    if (!config) {
        if (fromRoute) {
            await leavePage()
        }
        return
    }
    if (fromRoute) {
        await showMicroApp({...config, presentation: 'page'})
        return
    }
    const newWindow = !!request && typeof request === 'object' && (request as MicroAppOpenRequest).newWindow === true
    if (shouldPopout(config, newWindow)) {
        // 主程序里开着的这个随之关闭
        await openPopout(config)
        await destroyMicroApp(config.name)
        return
    }
    await showMicroApp({...config, presentation: preferredPresentation(config, isApp || isMobileWeb())})
}

/** 校验并组装配置，打不开时提示并返回 null */
async function resolveApp(request: unknown): Promise<MicroAppConfig | null> {
    const store = useMicroAppStore()
    const result = buildConfig(request, {
        ids: store.ids,
        menus: store.menus,
        serverUrl: apiUrl('../'),
        variables: {
            theme: themeName.value,
            language: languageName,
            storeHiddenAppIds: useSystemStore().appAiHidden ? [AI_APP_ID] : [],
        },
    })
    if ('error' in result) {
        if (result.error === 'not_installed') {
            void dialog.warning($L('应用未安装'))
        } else if (result.error === 'no_entry') {
            void dialog.warning($L('应用入口不存在'))
        }
        return null
    }
    const {config} = result
    if (config.id === AI_APP_ID && !store.aiVisible) {
        return null
    }
    if (config.sdk && await versionBlocked(config.id, config.title)) {
        return null
    }
    return config
}

/** 直接在独立窗口打开：⌘ / Ctrl + 点击，或 Electron 设置了页面型应用默认独立窗口 */
function shouldPopout(config: MicroAppConfig, newWindow: boolean): boolean {
    if (config.external || !canPopout(config)) {
        return false
    }
    return newWindow || (isElectron && preferredPresentation(config, false) === 'page' && appWindowSettings.value.standalone)
}

/** 弹出成独立窗口，并销毁容器里的这个（胶囊「新标签页 / 新窗口打开」、应用 popout()） */
export async function popoutMicroApp(name: string): Promise<void> {
    const app = findApp(name)
    if (!app) {
        void dialog.error($L('应用不存在'))
        return
    }
    await openPopout(app)
    await destroyMicroApp(name)
}

/** 独立窗口放回主窗口时交给主窗口的频道（Electron 广播、浏览器 BroadcastChannel） */
const DOCK_BACK_CHANNEL = 'microapp:dockBack'

/** 浏览器：交给开着的主程序标签，有标签接收返回 true */
function handOverToMainTab(config: MicroAppConfig): Promise<boolean> {
    return new Promise(resolve => {
        const channel = new BroadcastChannel(DOCK_BACK_CHANNEL)
        const finish = (accepted: boolean) => {
            clearTimeout(timer)
            channel.close()
            resolve(accepted)
        }
        const timer = setTimeout(() => finish(false), 500)
        channel.onmessage = (event: MessageEvent<{type?: string}>) => {
            if (event.data?.type === 'accepted') {
                finish(true)
            }
        }
        channel.postMessage({type: 'dock', config: clone(config)})
    })
}

/**
 * 独立窗口里的应用回到主程序打开（胶囊「移回主窗口 / 回到 DooTask 中打开」、Electron 标签拖到主窗口上）：问过应用后，
 * Electron 交给主窗口并关掉本窗口；浏览器交给开着的主程序标签并关掉本标签，没有主程序标签（或关不掉）时本标签换成主程序
 */
export async function dockBack(): Promise<void> {
    const app = frontmostApp()
    const config = app && backups.get(app.name)
    if (!app || !config || !await askClose(app.name, true)) {
        return
    }
    if (isElectron) {
        electronBroadcast(DOCK_BACK_CHANNEL, clone(config))
        electronSend('mainWindowActive')
        electronSend('windowDestroy')
        return
    }
    if (await handOverToMainTab(config)) {
        window.close()
    }
    window.location.href = router.resolve(pageLocation(config)).href
}

/** Electron 独立窗口的标签拖到主窗口上（主进程发 microAppDockBack） */
export function listenDockBack(): () => void {
    return electronListen('microAppDockBack', () => {
        void dockBack()
    })
}

/** 主程序接收放回来的应用：按记住的打开方式打开 */
export function acceptDockBack(): () => void {
    const show = (config: MicroAppConfig) => {
        void showMicroApp({...config, presentation: preferredPresentation(config, isMobileWeb())})
    }
    if (isElectron) {
        return electronListen<MicroAppConfig>(DOCK_BACK_CHANNEL, show)
    }
    const channel = new BroadcastChannel(DOCK_BACK_CHANNEL)
    channel.onmessage = (event: MessageEvent<{type?: string, config?: MicroAppConfig}>) => {
        if (event.data?.type === 'dock' && event.data.config) {
            channel.postMessage({type: 'accepted'})
            show(event.data.config)
        }
    }
    return () => channel.close()
}

/** 重启：用最近一次的配置重新加载（胶囊菜单恢复成配置的） */
export function restartMicroApp(name: string): void {
    const app = findApp(name)
    const backup = backups.get(name)
    if (!app || !backup) {
        void dialog.error($L('应用不存在'))
        return
    }
    Object.assign(app, clone(backup))
    remount(name)
}

/** 应用当前所在页面的地址：跨域读不到、跳到别的域时为 null */
function frameUrl(name: string, origin: string): string | null {
    try {
        const href = frameWindows.get(name)?.()?.location.href
        return href && new URL(href).origin === origin ? href : null
    } catch {
        return null
    }
}

/** 重新加载当前页：和重启一样换新 iframe（胶囊菜单恢复成配置的），但停在应用当前所在的页面；读不到当前页时等于重启 */
export function reloadMicroApp(name: string): void {
    const app = findApp(name)
    const backup = backups.get(name)
    if (!app || !backup) {
        void dialog.error($L('应用不存在'))
        return
    }
    const url = frameUrl(name, app.origin)
    if (url) {
        reloadUrls.set(name, url)
    }
    Object.assign(app, clone(backup))
    remount(name)
}

/** 新 iframe 从哪个地址打开（MicroAppFrame 建立时取一次）：重新加载时是当时所在的页，其他情况是入口地址 */
export function takeFrameUrl(app: MicroAppInstance): string {
    const url = reloadUrls.get(app.name)
    reloadUrls.delete(app.name)
    return url ?? app.url
}

/** 胶囊里切换打开方式（只有桌面端）：按应用记住，按新方式重新打开 */
export async function changePresentation(name: string, presentation: MicroAppPresentation): Promise<void> {
    const backup = backups.get(name)
    if (!backup) {
        return
    }
    savePresentation(name, presentation)
    microAppState.switchings.push(name)
    setTimeout(() => endSwitching(name), SWITCH_TIMEOUT)
    await destroyMicroApp(name)
    await showMicroApp({...backup, presentation})
}

function endSwitching(name: string): void {
    if (microAppState.switchings.includes(name)) {
        microAppState.switchings = microAppState.switchings.filter(item => item !== name)
    }
}

/** 切到已打开的应用（侧栏「已打开的应用」）：路由页跳过去，窗口显示出来并提到最前 */
export function showOpenedApp(name: string): void {
    const app = findApp(name)
    if (app && (app.isOpen || app.alive) && placementOf(app) === 'window') {
        activate(app)
        return
    }
    const path = pagePaths.get(name)
    if (path) {
        goForward(path)
    }
}

/** 保留着的路由页（网页端叠在页面区上渲染），按打开顺序 */
export function keptPages(): MicroAppInstance[] {
    return microAppState.apps.filter(app => (app.isOpen || app.alive) && placementOf(app) === 'page')
}

/** 要渲染的浮动窗口：开着的、离开的（隐藏着保留内容）、正在关闭的 */
export function openWindows(): MicroAppInstance[] {
    return microAppState.apps.filter(app => (app.isOpen || app.alive || microAppState.closings.includes(app.name)) && placementOf(app) === 'window')
}

/** 侧栏「已打开的应用」：显示着和保留着的路由页、窗口，按打开顺序 */
export function openedApps(): MicroAppInstance[] {
    return microAppState.apps.filter(app => (app.isOpen || app.alive || microAppState.switchings.includes(app.name)) && placementOf(app) !== 'full' && !app.transient)
}

/** 胶囊里应用的菜单被点击 */
export function sendMenuClick(name: string, value: string): void {
    frames.get(name)?.emit('capsule.menu', {value})
}

/**
 * 标题栏高度与胶囊位置（离应用区域上边、右边的距离；default 时标题栏的高度让胶囊上下居中）
 * - 移动端（手机网页、App 同一套）：标题栏 44，胶囊离上 7、右 12，沉浸式也放在同样位置（应用导航栏做 44 高就和普通标题栏一致）
 * - 桌面端：标题栏 48，胶囊离上、右各 9；沉浸式窗口也按 48 高的标题栏放
 * - 沉浸式整页和独立窗口：胶囊放在主程序页面标题行右侧按钮的位置（离上 37、右 32，和「应用」「文件」页的标题同一条中线），
 *   应用顶栏跟着胶囊排，嵌在主程序里和弹出成独立窗口看起来一样（独立窗口上面是标签栏，和主程序在浏览器里打开时一样）
 */
export function capsuleLayout(app: Pick<MicroAppConfig, 'presentation' | 'chrome'>): {titleBar: number, top: number, right: number} {
    const immersive = app.chrome === 'immersive'
    if (windowState.portrait || isApp) {
        return {titleBar: 44, top: 7, right: 12}
    }
    const placement = placementOf(app)
    if (immersive && placement !== 'window') {
        return {titleBar: 48, top: 37, right: 32}
    }
    return {titleBar: 48, top: 9, right: 9}
}

/** 胶囊出现的场景（menu_items 的 capsule.position 按它配）：手机（竖屏网页、App）/ 桌面浮动窗口 / 桌面整页和独立窗口 */
export function capsuleScene(app: Pick<MicroAppConfig, 'presentation'>): MicroAppCapsuleScene {
    if (windowState.portrait || isApp) {
        return 'mobile'
    }
    return placementOf(app) === 'window' ? 'window' : 'page'
}

/** 应用临时改的胶囊位置（setCapsulePosition）：记下当时的场景和呈现位置，换了就作废；应用重新加载、重新打开时清掉 */
const capsuleOverrides = reactive(new Map<string, {key: string, position: MicroAppCapsulePosition}>())

function capsuleOverrideKey(app: Pick<MicroAppConfig, 'presentation'>): string {
    return `${capsuleScene(app)}/${placementOf(app)}`
}

// 容器里的应用换了场景或呈现位置，临时改的位置作废（换回来也不再生效；切竖屏时 iframe 会换一个，不能靠 watchCapsuleRect 清）
watch(
    () => Array.from(capsuleOverrides).filter(([name, item]) => {
        const app = findApp(name)
        return app && item.key !== capsuleOverrideKey(app)
    }).map(([name]) => name),
    names => names.forEach(name => capsuleOverrides.delete(name)),
)

/** 应用区域的大小（MicroAppSurface 量出来登记，用来把胶囊限制在区域里）；没登记的（App 应用窗口、独立页）按整个窗口算 */
const capsuleAreas = reactive(new Map<string, {width: number, height: number}>())

export function setCapsuleArea(name: string, size: {width: number, height: number} | null): void {
    if (size) {
        capsuleAreas.set(name, size)
    } else {
        capsuleAreas.delete(name)
    }
}

function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(value, max))
}

/**
 * 告诉应用的胶囊位置：沉浸式叠在内容右上角（窗口贴着屏幕顶边时让出安全区）；default 在主程序标题栏里，不占内容区
 * - 沉浸式的位置：应用临时改的（top 和 getCapsuleRect 一样从页面顶边算）> menu_items 里这个场景配的（top 从安全区下沿算）> 主程序默认
 * - 数值不限，只把胶囊整个留在应用区域里：上不进安全区、下不出底边，左右不出两边
 */
export function capsuleRect(app: MicroAppConfig): CapsuleRect {
    if (app.chrome !== 'immersive') {
        return {top: 0, right: 0, width: 0, height: 0}
    }
    const layout = capsuleLayout(app)
    const preset = app.capsulePosition?.[capsuleScene(app)]
    const edges = safeEdges(app)
    const area = safeArea()
    const safeTop = edges.top ? area.top : 0
    const safeBottom = edges.bottom ? area.bottom : 0
    const override = capsuleOverrides.get(app.name)
    const custom = override?.key === capsuleOverrideKey(app) ? override.position : {}
    const top = custom.top ?? safeTop + (preset?.top ?? layout.top)
    const right = custom.right ?? preset?.right ?? layout.right
    const size = capsuleAreas.get(app.name) ?? {width: windowState.width, height: windowState.height}
    return {
        ...CAPSULE_SIZE,
        top: clamp(top, safeTop, Math.max(safeTop, size.height - safeBottom - CAPSULE_SIZE.height)),
        right: clamp(right, 0, Math.max(0, size.width - CAPSULE_SIZE.width)),
    }
}

/**
 * 应用临时改胶囊位置（只对沉浸式生效）：缺的一边用默认值，null 恢复默认；返回实际的位置（贴边后的）
 * 换打开方式、转屏后作废，应用里换页要自己调 null 恢复
 */
export function setCapsulePosition(app: MicroAppConfig, position: MicroAppCapsulePosition | null): CapsuleRect {
    if (app.chrome !== 'immersive') {
        console.warn(`[microapp] setCapsulePosition is ignored: ${app.name} is not immersive`)
    } else if (position) {
        capsuleOverrides.set(app.name, {key: capsuleOverrideKey(app), position: {...position}})
    } else {
        capsuleOverrides.delete(app.name)
    }
    return capsuleRect(app)
}

/** 原生画的胶囊离安全区下沿和右边的距离（App 应用窗口，原生自己加安全区）；非沉浸式为 null */
export function nativeCapsuleOffset(app: MicroAppConfig): {top: number, right: number} | null {
    if (app.chrome !== 'immersive') {
        return null
    }
    const rect = capsuleRect(app)
    return {top: rect.top - (safeEdges(app).top ? safeArea().top : 0), right: rect.right}
}

/** 胶囊位置变了（换打开方式、转屏、安全区变化）时回调，值没变不回调；返回取消函数 */
export function watchCapsuleRect(app: () => MicroAppConfig, callback: (rect: CapsuleRect) => void): () => void {
    let last = JSON.stringify(capsuleRect(app()))
    const check = () => {
        const rect = capsuleRect(app())
        const next = JSON.stringify(rect)
        if (next !== last) {
            last = next
            callback(rect)
        }
    }
    const stopWatch = watch(() => capsuleRect(app()), check)
    // 不在容器里的（App 外部应用宿主层）换了场景或呈现位置，临时改的位置作废
    const stopScene = watch(() => capsuleOverrideKey(app()), () => capsuleOverrides.delete(app().name))
    const stopSafeArea = onSafeAreaChange(check)
    return () => {
        stopWatch()
        stopScene()
        stopSafeArea()
    }
}

/** 交给宿主方法的窗口控制 */
export function windowControl(name: string): HostWindowControl {
    const app = () => {
        const found = findApp(name)
        if (!found) {
            throw new HostError('unsupported', 'window closed')
        }
        return found
    }
    return {
        presentation: () => placementOf(app()) === 'window' ? 'window' : 'page',
        capsuleRect: () => capsuleRect(app()),
        close: () => {
            void destroyMicroApp(name)
        },
        popout: async () => {
            if (!canPopout(app())) {
                throw new HostError('unsupported', 'popout is not allowed')
            }
            await popoutMicroApp(name)
        },
        setCapsuleMenus: (menus: MicroAppCapsuleMenu[]) => {
            app().capsuleMenus = menus
        },
        setCapsulePosition: position => setCapsulePosition(app(), position),
        setBeforeClose: (enabled: boolean) => toggle(beforeCloseApps, name, enabled),
        setNativeBack: options => setNativeBack(name, options),
        // 和焦点在主程序时按 Esc 走同一套（主程序的弹层、浮动窗口、整页应用各自接手，见 listenPageEscape）
        escape: () => {
            document.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', code: 'Escape', bubbles: true, cancelable: true}))
        },
        openApp: async (id: string, key: string, query?: MicroAppQuery) => {
            if (isAppWindow) {
                // 交给主页面决定怎么打开
                runAppCommand('microapp.open', {id, key, query})
                return
            }
            await openMicroApp({id, key, query})
        },
    }
}

/**
 * App 应用窗口（MicroAppHost 里调一次）：胶囊菜单、加载状态、原生返回要不要交给网页告诉原生；
 * 原生胶囊点了应用的菜单、请求关闭（问过应用、拦住时弹确认）、后台满了要挤掉（问过应用、不弹确认）
 * - 原生返回交给网页（nativeBack）：先关 DooTask 自己的弹层，再发 native_back 给应用；都没有了（刚好关掉）就由原生离开
 *   侧滑时画返回指示器：DooTask 自己的弹层开着时画，否则按应用登记时的 indicator
 */
export function connectAppWindow(name: string): () => void {
    const offs = [
        onBackHandler({
            active: () => true,
            back: () => {
                if (nativeBackApps.has(name)) {
                    emitNativeBack(name, 'back')
                } else {
                    appWindowSend('leave')
                }
            },
        }),
        onAppWindow('nativeBack', () => back()),
        watch(() => ({
            enabled: nativeBackApps.has(name) || hasLayer(),
            indicator: hasLayer() || nativeBackApps.get(name) !== false,
        }), state => appWindowSend('nativeBack', state), {immediate: true}),
        // 应用还没放进容器（独立页在读缓存配置）时不报：原生页一打开就在加载，先报 false 会撤掉加载层露出空白页、随后又盖回来
        watch(() => findApp(name) && microAppState.loadings.includes(name), loading => {
            if (loading !== undefined) {
                appWindowSend('loading', {loading})
            }
        }, {immediate: true}),
        watch(() => findApp(name)?.capsuleMenus, menus => menus && appWindowSend('menus', {menus: clone(menus)}), {deep: true, immediate: true}),
        watch(() => {
            const app = findApp(name)
            return app && nativeCapsuleOffset(app)
        }, offset => offset && appWindowSend('capsule', offset), {deep: true, immediate: true}),
        onAppWindow('menu', ({value}) => sendMenuClick(name, value)),
        onAppWindow('reload', () => reloadMicroApp(name)),
        onAppWindow('requestClose', () => {
            void requestClose(name)
        }),
        onAppWindow('evict', async () => {
            if (await askClose(name, false)) {
                appWindowSend('close')
            } else {
                appWindowSend('evictBlocked')
            }
        }),
        // 全局搜索是主页面的网页，在应用页底下看不到：交给主页面打开，应用页同时退出（同胶囊 ×，转到后台）
        registerCommand('search.open', keyword => {
            appWindowToMain({type: 'command', name: 'search.open', arg: keyword})
            appWindowSend('leave')
        }),
    ]
    return () => offs.forEach(off => off())
}

// 应用卸载 / 更新 / 重装时关闭并销毁相关窗口，丢掉缓存的应用令牌
onMicroAppsChanged(changes => {
    const ids = changes.map(change => change.id)
    ids.forEach(dropAppToken)
    microAppState.apps.filter(app => ids.includes(app.id)).forEach(app => {
        void destroyMicroApp(app.name)
    })
})
