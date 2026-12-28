/**
 * App 桥（RN 壳注入的 window.requireModuleJs，协议见 resources/app/docs/bridge-inventory.md）
 * 方法名和消息名与壳保持一致（包括 setBdageNotify、setUmengAlias 这类历史拼写），改名需 App 同步发版
 * 业务代码只用这里的函数；不在 App 里时全部空操作
 */
import {isAppWindow} from './app-window'
import {env, isApp} from './env'

export interface AppPageInfo {
    pageName: string
    pageType: string
    url: string
    params: Record<string, unknown>
}

/** eeui 模块：同步方法读页面内快照，异步方法结果走回调。用到哪个方法再登记 */
export interface EeuiModule {
    getPageInfo(pageName?: string): AppPageInfo | undefined
    /** 退回手机桌面（安卓；iOS 忽略） */
    goDesktop(): void
    /** 接管安卓返回键（iOS 没有返回键） */
    setPageBackPressed(options: {pageName?: string}, callback: () => void): void
    /** 上下安全区与屏幕高度（iOS 为 point，安卓为物理像素） */
    getSafeAreaInsets(callback: (result: AppSafeArea) => void): void
    keyboardHide(): void
    /** 用系统浏览器打开 */
    openWeb(url: string): void
    /** 打开原生页面（子页面 pageType 为 app、url 为 web.js，网页地址放在 params.url） */
    openPage(options: AppPageOptions, callback: (result: {status?: string}) => void): void
    copyText(text: string): void
    /** App 内部版本号（构建号） */
    getLocalVersion(): number
    /** 检查 App 新版本（只查询不弹窗） */
    checkUpdate(callback: (result: AppUpdateResult) => void): void
    getDeviceInfo(callback: (result: AppDeviceInfo) => void): void
    /** 持久化缓存，expired 为秒，0 永不过期（原生页面菜单文案从这里取） */
    setCachesString(key: string, value: string, expired: number): void
    /** 打开扫码页，扫到后回调 status 为 success、text 为扫码内容 */
    openScaner(options: Record<string, never>, callback: (result: {status: string, text?: string}) => void): void
    /** 系统深浅色（WebView 的 prefers-color-scheme 不一定跟着系统变） */
    getThemeName(): 'light' | 'dark'
    /** 跨 WebView 共享的内存变量（和子页面交换数据） */
    getVariate(key: string, defaultValue: string): string
    setVariate(key: string, value: string): void
    /** 原生轻提示；带 action（按钮文字）时点按钮回调 */
    toast(options: {message: string, type: string, duration: number, action?: string}, callback?: () => void): void
    /** 原生对话框：回调点的按钮下标；wait 的按钮转圈等 modalDone */
    modalDialog(options: AppModalDialog, callback: (index: number) => void): void
    /** 原生输入弹窗：点确定回调 {event: 'ok', value}（等 modalDone），点取消回调 {event: 'cancel'} */
    modalInput(options: AppModalInput, callback: (result: {event: 'ok', value: string} | {event: 'cancel'}) => void): void
    /** 告诉原生弹窗处理结果：close 为 true 关闭，false 留着 */
    modalDone(id: string, close: boolean): void
    /** 最近一张照片（created 为秒） */
    getLatestPhoto(callback: (result: AppLatestPhoto) => void): void
    /** 原生上传本地照片：先回调 ready（id 用来取消），再回调 success（data 为接口返回）或 error */
    uploadPhoto(params: AppUploadPhoto, callback: (result: AppUploadResult) => void): void
    cancelUploadPhoto(id: string, callback: (result: {status: string}) => void): void
    /** iOS 摇一摇撤销（Android 无操作） */
    shakeToEditOn(): void
    shakeToEditOff(): void
}

/** 原生对话框按钮样式 */
export type AppButtonStyle = 'default' | 'destructive' | 'warning' | 'cancel' | 'secondary'

export interface AppModalDialog {
    id: string
    title?: string
    /** 只认 <br> 与 <b> / <strong> */
    message?: string
    icon?: 'error' | 'warning' | 'success' | 'info'
    buttons: {text: string, style?: AppButtonStyle, wait?: boolean}[]
}

export interface AppModalInput {
    id: string
    title: string
    value: string
    placeholder?: string
    okText: string
    cancelText: string
    okStyle: Exclude<AppButtonStyle, 'cancel' | 'secondary'>
    multiline: boolean
    maxLength?: number
    numeric: boolean
}

export interface AppLatestPhoto {
    status: string
    thumbnail: {width: number, height?: number, base64: string}
    original: {width: number, height?: number, path: string, name?: string}
    created: number
    error?: string
}

export interface AppUploadPhoto {
    url: string
    data: Record<string, unknown>
    headers: Record<string, string>
    path: string
    fieldName: string
}

export type AppUploadResult = {status: 'ready', id: string} | {status: 'success', data: {ret: number, msg?: string, data?: unknown}} | {status: 'error', error?: string}

export interface AppUpdateResult {
    status: 'update' | 'latest' | 'error'
    /** 商店里的最新版本（status 为 update / latest 时有） */
    version?: string
    /** 下载 / 商店地址（status 为 update 时有） */
    url?: string
}

export interface AppDeviceInfo {
    status: 'success' | 'error'
    brand: string
    model: string
    modelName: string
    deviceName: string
    systemName: string
    systemVersion: string
}

export interface AppPageOptions {
    pageType: 'app'
    pageTitle: string
    url: 'web.js'
    softInputMode: 'resize'
    params: {
        url: string
        /** 本地文件允许跨域 */
        allowAccess: boolean
        showProgress: boolean
        /** 标题固定为 pageTitle，不跟网页标题变 */
        titleFixed?: boolean
        /** 隐藏导航栏的完成按钮 */
        hiddenDone?: boolean
    }
}

export interface AppSafeArea {
    status: 'success' | 'error'
    top: number
    bottom: number
    height: number
}

/** webview 模块 */
export interface WebviewModule {
    sendMessage(message: {action: string, [key: string]: unknown}): void
    /** WebView 自身能否滚动（弹窗打开时关掉，免得拖动带着整页走） */
    setScrollEnabled(enabled: boolean): void
    /** 键盘弹出时是否抬起 WebView */
    setKeyboardAvoid(enabled: boolean): void
    /** 截取当前页面快照，回调是否成功 */
    createSnapshot(callback: (ok: boolean) => void): void
    /** 用快照盖住页面（切到后台时，多任务界面不露出内容） */
    showSnapshot(): void
    hideSnapshot(): void
    /** 长按内容是否振动（仅安卓） */
    setHapticBackEnabled(enabled: boolean): void
    /** 当前 WebView 跳转（相同地址重新加载） */
    setUrl(url: string): void
    /** 长按不触发系统选字（仅安卓） */
    setDisabledUserLongClickSelect(disabled: boolean): void
}

interface AppModules {
    eeui: EeuiModule
    webview: WebviewModule
}

/**
 * 壳调用网页的入口（window 全局函数）
 */
export interface AppCallbacks {
    __onAppActive(): void
    __onAppDeactive(): void
    /** 页面回到前台；从子页面返回时 resumeNum > 0 */
    __onPageResume(resumeNum: number): void
    __onPagePause(): void
    __onKeyboardStatus(event: {keyboardType: 'show' | 'hide', keyboardHeight: number}): void
    /** 网页里 target=_blank / window.open 的链接 */
    __onCreateTarget(url: string): void
    __onNotificationPermissionStatus(granted: boolean): void
    /** Android WebView 音视频权限结果 */
    __onPermissionRequest(type: 'recordAudio', granted: boolean): void
    __onMeetingEvent(event: Record<string, unknown>): void
    /** 点击推送通知 */
    __onNotificationClick(data: {dialog_id?: number, msg_id?: number}): void
    /** 深链接 */
    __handleLink(path: string): void
}

declare global {
    interface Window extends Partial<AppCallbacks> {
        requireModuleJs?: <K extends keyof AppModules>(name: K) => AppModules[K] | undefined
    }
}

const READY_TIMEOUT = 15_000
const READY_POLL = 200

/**
 * 等待壳注入桥，最长 15 秒；不在 App 里直接返回 true
 */
export async function waitAppBridge(timeout = READY_TIMEOUT): Promise<boolean> {
    if (!isApp) {
        return true
    }
    const start = Date.now()
    while (typeof window.requireModuleJs !== 'function') {
        if (Date.now() - start >= timeout) {
            return false
        }
        await new Promise(resolve => setTimeout(resolve, READY_POLL))
    }
    return true
}

/**
 * 取桥模块；不在 App 里或拿不到桥（如在 iframe 里）时返回 null，调用方据此退回网页实现
 */
export function appModule<K extends keyof AppModules>(name: K): AppModules[K] | null {
    if (!isApp || typeof window.requireModuleJs !== 'function') {
        return null
    }
    try {
        return window.requireModuleJs(name) ?? null
    } catch {
        return null
    }
}

/** 发送 sendMessage 消息（action 见协议第 5 节） */
export function appSend(action: string, payload: Record<string, unknown> = {}): void {
    appModule('webview')?.sendMessage({...payload, action})
}

/** 当前 WebView 是否 App 首页（原生子页面里另开的 WebView 不是） */
export function isAppFirstPage(): boolean {
    return appModule('eeui')?.getPageInfo()?.pageName === 'firstPage'
}

/** 是否可用 App 原生对话框（eeui 桥已注入，能盖在原生聊天 / 任务 / 微应用页上方） */
export function hasAppNativeDialog(): boolean {
    return !!appModule('eeui')
}

/** 设置壳调用的全局函数，返回撤销函数 */
export function setAppCallback<K extends keyof AppCallbacks>(name: K, handler: AppCallbacks[K]): () => void {
    const callbacks: Partial<AppCallbacks> = window
    callbacks[name] = handler
    return () => {
        if (callbacks[name] === handler) {
            delete callbacks[name]
        }
    }
}

let scrollLocks = 0

/** 锁住 App WebView 的滚动，返回解锁函数（多处同时锁时全部解锁才恢复） */
export function lockAppScroll(): () => void {
    scrollLocks++
    appModule('webview')?.setScrollEnabled(false)
    let released = false
    return () => {
        if (released) {
            return
        }
        released = true
        scrollLocks--
        appModule('webview')?.setScrollEnabled(scrollLocks <= 0)
    }
}

/**
 * 接管安卓返回键：handler 返回 false 表示网页没有可返回的内容，退回手机桌面
 * App 应用窗口里不接管：返回由原生决定（离开，或经 nativeBack 交给网页，见 microapp/host.ts connectAppWindow）
 */
export function onAppBackPressed(handler: () => boolean): void {
    if (env.platform !== 'android' || isAppWindow) {
        return
    }
    const eeui = appModule('eeui')
    eeui?.setPageBackPressed({pageName: 'firstPage'}, () => {
        if (!handler()) {
            eeui.goDesktop()
        }
    })
}

let longPressTimer: ReturnType<typeof setTimeout> | undefined

/** 接下来一段时间内长按不触发系统选字（安卓键盘弹出时长按消息，免得输入框失焦页面抖动） */
export function suppressLongPressSelect(duration: number): void {
    const webview = appModule('webview')
    if (!webview || env.platform !== 'android') {
        return
    }
    clearTimeout(longPressTimer)
    webview.setDisabledUserLongClickSelect(true)
    longPressTimer = setTimeout(() => webview.setDisabledUserLongClickSelect(false), duration)
}

/** 轻触感反馈（长按弹菜单等），和原生页的触感一致；不在 App 里什么都不做 */
export function appHaptic(): void {
    appSend('haptic')
}
