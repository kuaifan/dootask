/**
 * 登录失效、网络异常的全局提示（App.vue 里调一次）
 * - 登录失效：不能用 Esc、返回关掉；Electron 子窗口只能关窗口或刷新，其他按确定退出到登录页；登录页上不弹
 * - 网络异常：横屏弹窗（忽略 / 检查），竖屏由底栏上方的提示条显示（NetworkAlert）
 *   异常期间每 3 秒、网络恢复（online）时自动检查，请求系统设置成功即关闭；没配置服务器时直接关闭
 */
import {watch} from 'vue'
import {useEventListener, useIntervalFn} from '@vueuse/core'
import {useRoute} from 'vue-router'
import {$L} from '@/i18n'
import {hasAppNativeDialog} from '@/platform/app'
import {focusMainWindow} from '@/platform/electron'
import {env} from '@/platform/env'
import {reloadPage} from '@/platform/page'
import {hasServer} from '@/platform/url'
import {idbGet} from '@/storage/idb'
import {useSystemStore} from '@/system/settings'
import {dialog} from '@/ui/dialog'
import {useUserStore} from '@/user/store'
import {signOut} from './session'
import {appStatus} from './status'
import {windowState} from './window-state'

const NETWORK_CHECK_INTERVAL = 3000

let checking: Promise<void> | null = null

/** 检查网络：请求系统设置，成功即清掉网络异常；失败时 reject */
export function checkNetwork(): Promise<void> {
    if (!hasServer()) {
        appStatus.networkError = ''
        return Promise.resolve()
    }
    checking ??= useSystemStore().load(true).then(() => {
        appStatus.networkError = ''
    }).finally(() => {
        checking = null
    })
    return checking
}

function createAuthExpiredOpener() {
    let nativeOpen = false
    return (message: string, signal: AbortSignal) => {
        if (env.isSubWindow) {
            void dialog.confirm({
                type: 'error',
                content: message,
                persistent: true,
                signal,
                cancelText: $L('关闭窗口'),
                okText: $L('刷新'),
                onCancel: () => window.close(),
                onOk: async () => {
                    const saved = await idbGet('userInfo')
                    const nextToken = saved && Number(saved.userid) > 0 ? String(saved.token ?? '') : ''
                    if (!nextToken || nextToken === useUserStore().expiredToken) {
                        focusMainWindow()
                        throw message
                    }
                    reloadPage()
                },
            })
            return
        }
        // App 原生弹窗可浮在聊天 / 任务 / 微应用等原生页之上，不传 signal 以避免退回被遮挡的网页弹窗
        if (hasAppNativeDialog()) {
            if (nativeOpen) {
                return
            }
            nativeOpen = true
            void dialog.error({
                content: message,
                persistent: true,
                onOk: () => void signOut(),
            }).finally(() => {
                nativeOpen = false
            })
            return
        }
        void dialog.error({
            content: message,
            persistent: true,
            signal,
            onOk: () => void signOut(),
        })
    }
}

function showNetworkError(message: string, signal: AbortSignal) {
    void dialog.confirm({
        type: 'error',
        content: message,
        persistent: true,
        signal,
        cancelText: $L('忽略'),
        okText: $L('检查'),
        onCancel: () => {
            appStatus.networkError = ''
        },
        onOk: () => checkNetwork().catch(() => Promise.reject($L('网络连接失败'))),
    })
}

/** 值变化时关掉上一个弹窗，有值再弹新的 */
function watchDialog(source: () => string | false, open: (message: string, signal: AbortSignal) => void) {
    let controller: AbortController | null = null
    watch(source, value => {
        controller?.abort()
        controller = null
        if (value) {
            controller = new AbortController()
            open(value, controller.signal)
        }
    }, {immediate: true})
}

export function useAppExceptions(): void {
    const route = useRoute()

    watchDialog(() => route.name !== 'login' && appStatus.authExpired, createAuthExpiredOpener())
    watchDialog(() => windowState.landscape && appStatus.networkError, showNetworkError)

    const autoCheck = () => checkNetwork().catch(() => {})
    const timer = useIntervalFn(autoCheck, NETWORK_CHECK_INTERVAL, {immediate: false})
    watch(() => !!appStatus.networkError, error => {
        if (error) {
            timer.resume()
        } else {
            timer.pause()
        }
    }, {immediate: true})
    useEventListener(window, 'online', () => {
        if (appStatus.networkError) {
            void autoCheck()
        }
    })
}
