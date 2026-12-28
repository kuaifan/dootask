/**
 * Electron 桥（electron/electron-preload.js 通过 contextBridge 暴露的 window.electron）
 * 业务代码不直接用 window.electron，只用这里的函数；不在 Electron 里时全部空操作
 */
import {isElectron} from './env'

interface ElectronBridge {
    request(message: Record<string, unknown>, callback: (data: unknown) => void, error: (msg: string, e: unknown) => void): void
    sendMessage(action: string, args?: unknown): void
    sendAsync(action: string, args?: unknown): Promise<unknown>
    listener(action: string, callback: (args: unknown) => void): () => void
}

/**
 * 主进程调用网页的入口（window 全局函数），返回 true 表示网页已处理、主进程不再执行默认行为
 */
export interface ElectronCallbacks {
    /** 关闭窗口前（registerCloseInterceptor 后生效） */
    __onBeforeUnload(): boolean | void
    /** 网页要打开新窗口前 */
    __onBeforeOpenWindow(info: {url: string}): boolean
}

declare global {
    interface Window extends Partial<ElectronCallbacks> {
        electron?: ElectronBridge
    }
}

/** 单向通知主进程 */
export function electronSend(action: string, args?: unknown): void {
    if (isElectron) {
        window.electron!.sendMessage(action, args)
    }
}

/** 广播给其他窗口（不含自己），对方用 electronListen(channel) 接收 */
export function electronBroadcast(channel: string, payload?: unknown): void {
    electronSend('broadcastCommand', {channel, payload})
}

/** 销毁所有子窗口（主窗口退出登录时调用，避免卡在子窗口 beforeunload 拦截） */
export function destroyChildWindows(): void {
    electronSend('childWindowDestroyAll')
}

/** 激活并聚焦主窗口 */
export function focusMainWindow(): void {
    electronSend('mainWindowActive')
}

/** 调用主进程并等待返回值；不在 Electron 里返回 undefined */
export async function electronInvoke<T = unknown>(action: string, args?: unknown): Promise<T | undefined> {
    if (!isElectron) {
        return undefined
    }
    return await window.electron!.sendAsync(action, args) as T
}

/** 经 rendererReq 通道的请求（文件读写等），主进程报错时 reject */
export function electronRequest<T = unknown>(message: {action: string, [key: string]: unknown}): Promise<T | undefined> {
    if (!isElectron) {
        return Promise.resolve(undefined)
    }
    return new Promise((resolve, reject) => {
        window.electron!.request(message, data => resolve(data as T), msg => reject(new Error(msg)))
    })
}

/** 监听主进程消息，返回取消函数 */
export function electronListen<T = unknown>(action: string, callback: (args: T) => void): () => void {
    if (!isElectron) {
        return () => {}
    }
    return window.electron!.listener(action, args => callback(args as T))
}

/** 设置主进程调用的全局函数，返回撤销函数 */
export function setElectronCallback<K extends keyof ElectronCallbacks>(name: K, handler: ElectronCallbacks[K]): () => void {
    const callbacks: Partial<ElectronCallbacks> = window
    callbacks[name] = handler
    return () => {
        if (callbacks[name] === handler) {
            delete callbacks[name]
        }
    }
}
