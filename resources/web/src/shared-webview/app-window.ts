/**
 * 主页面接收 App 应用窗口交来的事（platform/app-window.ts 的 appWindowToMain，原生加上应用入口 window 后调 window.__shellAppWindow）
 * 原生页只有主页面能开，应用窗口里要开的都交到这里，原生页压在应用页上面：
 * - command：应用窗口里本页没登记的全局命令（打开任务、会话、别的应用等）
 * - openNative：打开原生页（AI 助手、发起 / 加入会议等），参数补上 appWindow（应用入口），原生页按需取用（如 AI 助手的页面标签）
 * - userSelect / userSelectSubmitted：原生选择会员页，确定、关闭经原生转回应用窗口处理
 */
import type {AppWindowMainEvent} from '@/platform/app-window'
import {runCommand, type ShellCommand} from '@/shell/commands'
import {shellOpenNative} from './shell'
import {openRelayedUserSelect, settleRelayedUserSelect} from './user-select'

type AppWindowEvent = AppWindowMainEvent & {window: string}

declare global {
    interface Window {
        __shellAppWindow?: (event: AppWindowEvent) => void
    }
}

export function handleAppWindowEvent(event: AppWindowEvent): void {
    switch (event?.type) {
        case 'command':
            (runCommand as (name: ShellCommand, arg?: unknown) => boolean)(event.name, event.arg)
            break
        case 'openNative':
            shellOpenNative(event.name, {...event.params, appWindow: event.window})
            break
        case 'userSelect':
            openRelayedUserSelect(event.window, event.id, event.options, event.value)
            break
        case 'userSelectSubmitted':
            settleRelayedUserSelect(event.call, event.ok)
            break
    }
}

export function setupSharedWebViewAppWindow(): void {
    window.__shellAppWindow = handleAppWindowEvent
}
