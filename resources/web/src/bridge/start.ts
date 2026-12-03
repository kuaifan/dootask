/**
 * 桥接页启动：用桥接令牌访问接口，挂载弹框 / 轻提示 / 图片查看 / 选人，和应用页面建立宿主会话（channel: bridge）
 * - 应用令牌：先用换来的，快过期或失效时用桥接令牌续（apps/bridge/token）
 * - 操作主程序：本页能处理的（图片查看）直接处理，其余经服务端转给用户在线的客户端主窗口；
 *   没有在线的客户端时让应用页面打开主程序的深度链接（地址上的 command 参数）
 * - 下载、深度链接由应用页面打开（本页是隐藏的 iframe，弹出新窗口会被拦截）
 * - 宿主层的显示方式（overlay）告诉应用页面，由 SDK 调整 iframe 大小
 * - 桥接令牌失效（退出登录、过期）时清掉凭证，告诉应用页面要从 DooTask 重新打开
 */
import {createPinia} from 'pinia'
import {createApp, watch} from 'vue'
import {ApiError, configureApi, get, post} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {$L, loadLanguage} from '@/i18n'
import {RENEW_BEFORE, type AppToken} from '@/microapp/app-token'
import {selectImage} from '@/microapp/AppImageSelect.vue'
import {selectUsers} from '@/microapp/AppUserSelect.vue'
import {appUserInfo, hostMethods, welcomePayload, type AppTokenSource, type HostCommand, type HostContext} from '@/microapp/host-api'
import {overlayMode} from '@/microapp/overlay'
import {createHostSession, HostError} from '@/microapp/protocol'
import {runCommand, type ShellCommand} from '@/shell/commands'
import {isBridgeCommand} from '@/shell/main-command'
import {ui} from '@/ui'
import {toast} from '@/ui/toast'
import BridgeApp from './BridgeApp.vue'
import type {BridgeLink} from './types'
import '@/styles/main.css'

/** 主程序的深度链接：打开后执行命令（app/launch.ts） */
function deepLink(name: string, arg: unknown): string {
    const url = new URL(window.systemInfo.origin)
    url.searchParams.set('command', JSON.stringify({name, arg}))
    return url.href
}

function tokenSource(link: BridgeLink): AppTokenSource {
    let pending: Promise<AppToken> | null = null
    const renew = async (): Promise<AppToken> => {
        try {
            const {data} = await get<{token: string, expires_in: number}>('apps/bridge/token', undefined, {spinner: false})
            link.record = {...link.record, token: data.token, expiredAt: Date.now() + data.expires_in * 1000}
            link.save(link.record)
            return {token: link.record.token, expiredAt: link.record.expiredAt}
        } catch (error) {
            throw new HostError('auth_failed', error instanceof ApiError ? error.message : String(error))
        }
    }
    return force => {
        const {token, expiredAt} = link.record
        if (!force && expiredAt - Date.now() > RENEW_BEFORE) {
            return Promise.resolve({token, expiredAt})
        }
        pending ??= renew().finally(() => {
            pending = null
        })
        return pending
    }
}

function commandRelay(link: BridgeLink): HostCommand {
    const relay = async (name: ShellCommand, arg: unknown) => {
        try {
            const {data} = await post<{delivered: number}>('apps/bridge/command', {name, arg}, {spinner: false})
            if (data.delivered > 0) {
                toast.success($L('已在 DooTask 客户端中打开'))
            } else {
                link.post({kind: 'bridge', action: 'open', url: deepLink(name, arg)})
            }
        } catch (error) {
            toastApiError(error)
        }
    }
    return (name, arg) => {
        if ((runCommand as (name: ShellCommand, arg?: unknown) => boolean)(name, arg) || !isBridgeCommand(name)) {
            return
        }
        void relay(name, arg)
    }
}

/** 启动桥接页，返回接收应用页面消息的函数 */
export async function startBridge(link: BridgeLink): Promise<(message: unknown) => void> {
    configureApi({
        authHeaders: () => ({Authorization: `Bearer ${link.record.bridgeToken}`}),
        authExpired: msg => {
            link.clear()
            link.post({kind: 'bridge', action: 'fail', message: msg})
        },
    })
    await loadLanguage()
    const {data: user} = await get<Record<string, unknown>>('users/info', undefined, {spinner: false})

    for (const el of [document.documentElement, document.body]) {
        el.style.setProperty('background', 'transparent', 'important')
    }
    createApp(BridgeApp).use(createPinia()).use(ui).mount('#app')

    const ctx: HostContext = {
        appid: link.record.appid,
        win: null,
        selectUsers,
        selectImage,
        token: tokenSource(link),
        user: () => appUserInfo(user),
        command: commandRelay(link),
        download: url => link.post({kind: 'bridge', action: 'open', url}),
    }
    const methods = hostMethods(ctx)
    // 主程序本机的偏好，桥接页里没有意义
    delete methods['getHostPreference']
    delete methods['setHostPreference']
    const session = createHostSession({
        send: message => link.post(message),
        welcome: () => welcomePayload(ctx, link.record.key, methods, 'bridge'),
        methods,
    })
    watch(overlayMode, mode => link.post({kind: 'bridge', action: 'overlay', mode}))
    return message => session.receive(message)
}
