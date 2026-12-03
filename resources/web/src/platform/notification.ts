/**
 * 系统通知（浏览器 Notification、Electron 主进程通知）；App 不走这里（App 用页面内横幅，后台由原生推送）
 * - 浏览器还没授权时：等用户点按页面再请求（Safari 等要求用户操作触发），授权成功弹一条提示；关掉询问框没选的下次点按再问
 * - 同 tag 的通知互相替换
 * - 点击：窗口回到前台并交给 onNotificationClick 的处理函数；Electron 支持在通知里直接回复（onNotificationReply）
 * - App 的推送权限：checkAppNotifyPermission 查询，结果写到 appNotifyGranted（消息页据此提示去开启）
 */
import {ref} from 'vue'
import {appSend, setAppCallback} from './app'
import {electronListen, electronSend} from './electron'
import {isApp, isElectron} from './env'

export interface SystemNotification<T = Record<string, unknown>> {
    title: string
    body: string
    icon: string
    tag: string
    data: T
    /** 通知里的回复框占位文字（只有 Electron 支持回复） */
    replyPlaceholder?: string
}

type ClickHandler = (notification: SystemNotification) => void
type ReplyHandler = (notification: SystemNotification, text: string) => void

const clickHandlers = new Set<ClickHandler>()
const browserSupported = !isApp && !isElectron && 'Notification' in window

/** 现在能不能弹系统通知 */
export function canNotify(): boolean {
    return isElectron || (browserSupported && Notification.permission === 'granted')
}

/**
 * 浏览器还没决定授权时，在用户第一次点按页面时请求；授权成功后弹 grantedTitle
 */
export function requestNotifyPermission(grantedTitle: string): void {
    if (!browserSupported || Notification.permission !== 'default') {
        return
    }
    document.addEventListener('pointerdown', async () => {
        const permission = await Notification.requestPermission()
        if (permission === 'granted') {
            new Notification(grantedTitle)
        } else if (permission === 'default') {
            // 关掉了询问框没选：下次点按再问
            requestNotifyPermission(grantedTitle)
        }
    }, {once: true, capture: true})
}

export function showNotification(notification: SystemNotification): void {
    if (isElectron) {
        electronSend('openNotification', {
            ...notification,
            hasReply: !!notification.replyPlaceholder,
        })
        return
    }
    if (!canNotify()) {
        return
    }
    const {title, body, icon, tag, data} = notification
    const item = new Notification(title, {body, icon, tag, data})
    item.onclick = () => {
        item.close()
        window.focus()
        clickHandlers.forEach(handler => handler(notification))
    }
}

/** 点击通知，返回取消函数 */
export function onNotificationClick(handler: ClickHandler): () => void {
    clickHandlers.add(handler)
    const off = electronListen<SystemNotification>('clickNotification', notification => {
        electronSend('mainWindowActive')
        handler(notification)
    })
    return () => {
        clickHandlers.delete(handler)
        off()
    }
}

/** 在通知里回复（Electron），返回取消函数 */
export function onNotificationReply(handler: ReplyHandler): () => void {
    return electronListen<SystemNotification & {reply: string}>('replyNotification', ({reply, ...notification}) => {
        handler(notification, reply)
    })
}

/** App 是否允许推送通知（查询前当作允许，不误报） */
export const appNotifyGranted = ref(true)

if (isApp) {
    setAppCallback('__onNotificationPermissionStatus', granted => {
        appNotifyGranted.value = granted
    })
}

/** 查询 App 推送权限，结果写到 appNotifyGranted */
export function checkAppNotifyPermission(): void {
    appSend('getNotificationPermission')
}

/** 打开 App 的系统设置页（去开启推送权限） */
export function openAppNotifySetting(): void {
    appSend('gotoSetting')
}
