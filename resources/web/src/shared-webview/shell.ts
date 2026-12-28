/**
 * App 单 WebView 搬运的壳协议：只在原生注入 window.SharedWebView 时生效，其他环境下各入口空操作或返回 false（shellYieldsTo 例外，见其注释）
 * 协议见 App 的 docs/shared-webview.md 与 docs/chat-rewrite/bridge.md
 *
 * 一个 H5 层的状态 = 层内路由历史 + 打开的会话弹窗、任务弹窗（应用有自己的 WebView，不在层里）
 * - __shellNavigate(state, token)：恢复某一层（换层时），真正绘制后回 ready
 * - 层内跳转、开关会话 / 任务时回报 state，回到这一层时壳据此恢复
 * - __shellSetup({depth, nativePages})：本层深度（0 为主页面）与安装包带的原生页
 * - 原生页里打开网页内容时在原生页上叠一层 H5（openLayer），上层到底再返回时退出本层（exitLayer），不跨层后退
 *
 * 原生页的数据也走这条通道（与网页共用 store 缓存与实时推送）：
 * - 请求：__shellRequest(id, method, params)，网页回 {type: 'response', id, ok, data | error}；方法由各模块 registerShellHandler 登记
 * - 事件：shellEmit 推送 {type: 'event', name, data}
 * - 首屏数据：打开原生页时随带缓存里现成的数据（registerShellPreload）
 *
 * 层内历史按 history.state.position 的变化记：前进追加、后退弹出、替换改最后一条。
 * 层内返回在浏览器上一条正好是层内上一条时用 router.back()（页面栈有返回动画），否则 replace 回去；
 * 其余情况（层底、换层后浏览器历史和层内对不上）不让网页侧滑，免得退到别的层的页面
 *
 * 会话、任务由 setup.ts 以 LayerParts 接进来（本文件不依赖这些模块，业务模块可以直接引用这里的入口）
 */
import {nextTick, shallowRef, watch} from 'vue'
import type {RouteLocationRaw} from 'vue-router'
import {goForward} from '@/app/navigation'
import {router} from '@/app/router'
import {windowState} from '@/app/window-state'
import {appWindowToMain, isAppWindow, type AppWindowMessage} from '@/platform/app-window'
import {isApp} from '@/platform/env'
import {isTabRoute} from '@/shell/tabs'

interface ShellChannel {
    postMessage(message: string): void
}

/** 一层的状态：history 为层内路由（fullPath），最后一条是当前页 */
export interface LayerState {
    history: string[]
    dialogId: number
    taskId: number
}

/** 层状态里除路由以外的部分：读当前值、恢复成指定值 */
export interface LayerParts {
    /** 横屏的会话弹窗（竖屏的会话是路由，在层内历史里），0 为没开 */
    dialogId(): number
    setDialog(dialogId: number): void
    /** 任务弹窗，0 为没开 */
    taskId(): number
    setTask(taskId: number): void
}

type ShellHandler = (params: Record<string, unknown>) => unknown

declare global {
    interface Window {
        SharedWebView?: ShellChannel
        __shellRequest?: (id: string, method: string, params?: Record<string, unknown>) => Promise<void>
        __shellNavigate?: (state: Partial<LayerState> & {depth?: number}, token: string) => Promise<void>
        __shellSetup?: (config: {depth?: number, nativePages?: string[]}) => void
    }
}

const handlers = new Map<string, ShellHandler>()
const preloaders = new Map<string, (params: Record<string, string>) => unknown>()

let channel: ShellChannel | null = null
let parts: LayerParts
let layerHistory: string[] = []
let depth = 0
/** 安装包带的原生页（响应式：网页按它决定是否让给原生，如 AI 浮动按钮）；null 为壳还没告知（网页启动后原生才回 __shellSetup） */
const nativePages = shallowRef<string[] | null>(null)
let layerSeq = 0
let openingLayer = false
/** 恢复层期间：不回报状态、不记历史、不转原生页 */
let restoring = false
/** shellGoBack 用 replace 回上一条：按后退记 */
let goingBack = false
let lastPosition = 0

function post(message: Record<string, unknown>): void {
    channel?.postMessage(JSON.stringify(message))
}

function historyPosition(): number {
    const position: unknown = window.history.state?.position
    return typeof position === 'number' ? position : 0
}

/** 等两帧：内容真正绘制出来 */
function painted(): Promise<void> {
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
}

function layerState(): LayerState {
    return {history: layerHistory, dialogId: parts.dialogId(), taskId: parts.taskId()}
}

function report(): void {
    if (!restoring) {
        post({type: 'state', ...layerState()})
    }
}

async function navigate(state: Partial<LayerState> & {depth?: number}, token: string): Promise<void> {
    layerHistory = Array.isArray(state.history) ? [...state.history] : []
    if (typeof state.depth === 'number') {
        depth = state.depth
    }
    const route = layerHistory.at(-1)
    restoring = true
    try {
        // replace：浏览器历史不随换层增长，层内历史由壳记着
        if (route && route !== router.currentRoute.value.fullPath) {
            await router.replace(route).catch(() => {})
        }
        lastPosition = historyPosition()
        if (parts.taskId() !== (state.taskId ?? 0)) {
            parts.setTask(state.taskId ?? 0)
        }
        if (parts.dialogId() !== (state.dialogId ?? 0)) {
            parts.setDialog(state.dialogId ?? 0)
        }
        await nextTick()
        await painted()
    } finally {
        restoring = false
    }
    post({type: 'ready', token})
}

async function request(id: string, method: string, params?: Record<string, unknown>): Promise<void> {
    try {
        const handler = handlers.get(method)
        if (!handler) {
            throw new Error(`Unknown shell method: ${method}`)
        }
        const data = await handler(params ?? {})
        post({type: 'response', id, ok: true, data: data ?? null})
    } catch (error) {
        const {msg, message, handled} = (error ?? {}) as {msg?: string, message?: string, handled?: boolean}
        post({
            type: 'response',
            id,
            ok: false,
            error: msg || message || String(error),
            ...handled ? {handled: true} : {},
        })
    }
}

function trackHistory(path: string): void {
    const position = historyPosition()
    const delta = goingBack ? -1 : position - lastPosition
    goingBack = false
    lastPosition = position
    if (delta < 0) {
        layerHistory.splice(Math.max(1, layerHistory.length + delta))
        layerHistory[layerHistory.length - 1] = path
    } else if (delta === 0 && layerHistory.length > 0) {
        layerHistory[layerHistory.length - 1] = path
    } else {
        layerHistory.push(path)
    }
}

/** 在浏览器里后退正好回到层内上一条 */
function canRouterBack(): boolean {
    return layerHistory.length > 1 && window.history.state?.back === layerHistory.at(-2)
}

/** 接上壳（原生没注入 SharedWebView 时返回 false，什么都不做） */
export function installShell(layerParts: LayerParts): boolean {
    const bridge = window.SharedWebView
    if (!bridge || typeof bridge.postMessage !== 'function') {
        return false
    }
    channel = bridge
    parts = layerParts
    window.__shellSetup = config => {
        depth = Math.max(0, config?.depth ?? 0)
        nativePages.value = Array.isArray(config?.nativePages) ? config.nativePages : []
    }
    window.__shellRequest = request
    window.__shellNavigate = navigate

    router.afterEach((to, _from, failure) => {
        if (failure || restoring) {
            return
        }
        if (layerHistory.at(-1) !== to.fullPath || historyPosition() !== lastPosition) {
            trackHistory(to.fullPath)
            report()
        }
    })
    watch(() => [parts.dialogId(), parts.taskId()].join('/'), report)

    void router.isReady().then(() => {
        layerHistory = [router.currentRoute.value.fullPath]
        lastPosition = historyPosition()
        post({type: 'boot', ...layerState()})
    })
    return true
}

/** 是否在 App 的共享 WebView 里（壳协议可用） */
export function isShellActive(): boolean {
    return !!channel
}

/** 是否为原生页上面叠的 H5 层（不是主页面）：返回按钮恒可返回，到底时退出本层而不是回桌面 */
export function isShellUpperLayer(): boolean {
    return !!channel && depth > 0
}

/** 网页路由的完整地址（按当前路由模式），供原生的二级 WebView 打开 */
export function shellPageUrl(path: string): string {
    return new URL(router.resolve(path).href, window.location.href).href
}

/** 登记原生页调用的方法：返回值（可为 Promise）回给原生，出错时回错误信息（取 msg 或 message） */
export function registerShellHandler(method: string, handler: ShellHandler): () => void {
    handlers.set(method, handler)
    return () => {
        if (handlers.get(method) === handler) {
            handlers.delete(method)
        }
    }
}

/**
 * 一次登记一组方法，返回全部撤销的函数
 * 参数由原生传来、未经校验，各方法按自己声明的字段取用（数值、字符串自行转换）
 */
export function registerShellHandlers(map: Record<string, (params: never) => unknown>): () => void {
    const offs = Object.entries(map).map(([method, handler]) => registerShellHandler(method, handler as ShellHandler))
    return () => offs.forEach(off => off())
}

/** 登记原生页的首屏数据：打开该页时调用，返回缓存里现成的数据（没有返回 null） */
export function registerShellPreload<P extends Record<string, string>>(name: string, build: (params: P) => unknown): () => void {
    const builder = build as (params: Record<string, string>) => unknown
    preloaders.set(name, builder)
    return () => {
        if (preloaders.get(name) === builder) {
            preloaders.delete(name)
        }
    }
}

/** 向原生推送事件 */
export function shellEmit(name: string, data: unknown): void {
    post({type: 'event', name, data})
}

/** 网页侧滑会不会退到别的层（层底，或浏览器上一条不是层内上一条）：这时不让网页侧滑，iOS 层底交给原生侧滑 */
export function shellSwipeBlocked(): boolean {
    return !!channel && !canRouterBack()
}

/** 本层的路由历史（最后一条是当前页），不在壳里为 null */
export function shellLayerHistory(): readonly string[] | null {
    return channel ? layerHistory : null
}

/** 层内能不能后退（有层内历史，或是上层 H5：到底时退出本层） */
export function shellCanGoBack(): boolean {
    return layerHistory.length > 1 || depth > 0
}

/**
 * 返回由壳接管：层内有历史时在层内后退，上层到底时退出本层
 * @returns false 为不在壳里或主页面已到底，调用方按原逻辑处理
 */
export function shellGoBack(): boolean {
    if (!channel) {
        return false
    }
    if (layerHistory.length > 1) {
        if (canRouterBack()) {
            router.back()
        } else {
            goingBack = true
            router.replace(layerHistory.at(-2)!).catch(() => (goingBack = false))
        }
        return true
    }
    if (depth > 0) {
        post({type: 'exitLayer'})
        return true
    }
    return false
}

/** 此刻能打开这个原生页：在壳里、竖屏、安装包带它 */
function shellHasNative(name: string): boolean {
    return !!channel && windowState.portrait && !!nativePages.value?.includes(name)
}

/**
 * 网页这块常驻界面此刻该让给原生（如 AI 浮动按钮由原生画，盖在所有页面上）：竖屏，且安装包带这个原生页或壳还没告知带哪些（响应式）
 * - 没告知时先按让出：网页启动到原生回 __shellSetup 之间有空档，按不让会先画出网页的再被原生的换掉
 * - App 二级页面（openWindow 另开的 WebView）不接壳、收不到告知，原生的照样盖在上面，也让出
 */
export function shellYieldsTo(name: string): boolean {
    if (!windowState.portrait) {
        return false
    }
    if (!channel) {
        return isApp
    }
    return nativePages.value === null || nativePages.value.includes(name)
}

/**
 * 打开原生页：竖屏、安装包带这个原生页时发 openNative（带首屏数据）
 * - App 应用窗口不接壳：竖屏时交给主页面打开（压在应用页上面）；参数带 session 的原生页数据存在本页，主页面接不了，照旧走网页
 * @returns false 为没有这个原生页（或横屏、不在壳里），调用方继续走网页逻辑
 */
export function shellOpenNative(name: string, params: Record<string, string | number> = {}): boolean {
    if (isAppWindow) {
        if (!windowState.portrait || 'session' in params) {
            return false
        }
        appWindowToMain({type: 'openNative', name, params})
        return true
    }
    if (restoring || !shellHasNative(name)) {
        return false
    }
    const values = Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)]))
    post({type: 'openNative', name, params: values, preload: preloaders.get(name)?.(values) ?? null})
    return true
}

/** 原生打开应用页时要的信息（应用 WebView 里的网页另从 cacheMicroApps 按 name 读完整配置） */
export interface ShellMicroApp {
    name: string
    title: string
    /** 外部应用直接加载这个地址 */
    url: string
    icon: string
    external: boolean
    /** 外部应用接了 SDK：注入通道、叠宿主层 */
    sdk: boolean
    /** 外部应用通道的 origin 范围 */
    origins: string[]
    immersive: boolean
    /** 临时页面（入口不在任何菜单里）：退出应用页就销毁，不转后台，应用条不列 */
    transient: boolean
    /** 沉浸式胶囊一出现的位置（menu_items 的 capsule.position.mobile，top 从安全区下沿算），缺的一边原生用默认值 */
    capsule?: {top?: number, right?: number}
    /** 应用内容区的背景色（浅色、深色） */
    background: {light: string, dark: string}
}

/** 经原生发消息给 App 应用窗口（name 为应用入口） */
export function shellSendAppWindow(name: string, message: AppWindowMessage): void {
    post({type: 'appWindow', name, message})
}

/**
 * 打开应用页（原生页，每个应用一个独立 WebView）
 * @returns false 为不在壳里
 */
export function shellOpenMicroApp(app: ShellMicroApp): boolean {
    if (!channel) {
        return false
    }
    post({type: 'openMicroApp', app})
    return true
}

/**
 * 原生页里打开网页内容：在原生页上叠一层 H5，在新层里执行 open，原生页不退出；新层到底返回或关掉时回到原生页
 * 新层以当前路由为底，open 期间的路由变化都记到新层
 * @returns 是否叠了新层
 */
export async function shellOpenLayer(open: () => unknown): Promise<boolean> {
    if (!channel || openingLayer) {
        return false
    }
    openingLayer = true
    try {
        const token = `layer${++layerSeq}`
        depth += 1
        layerHistory = [router.currentRoute.value.fullPath]
        lastPosition = historyPosition()
        post({type: 'openLayer', token, ...layerState()})
        await open()
        await nextTick()
        await painted()
        post({type: 'ready', token})
        return true
    } finally {
        openingLayer = false
    }
}

/**
 * 原生页里打开网页路由：底栏那几页退出原生页回主页面看，其余叠一层 H5 打开
 * @returns true 为跳转了主页面路由，原生页要退出才看得到
 */
export function shellOpenRoute(route: RouteLocationRaw): boolean {
    const {name, params} = router.resolve(route)
    if (isTabRoute({name: name ?? undefined, params})) {
        goForward(route)
        return true
    }
    void shellOpenLayer(() => router.replace(route).catch(() => {}))
    return false
}
