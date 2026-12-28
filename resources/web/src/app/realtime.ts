/**
 * WebSocket 连接的生命周期
 * - 登录后连接、退出后断开
 * - 页面路径变化 1 秒后上报（服务端据此判断用户在看哪个会话 / 任务，决定是否推送通知）
 * - 重连成功后刷新基础数据
 * - 窗口回到前台时校验连接，不通就重连
 */
import {watch} from 'vue'
import {watchDebounced} from '@vueuse/core'
import {get} from '@/api/client'
import {closeSocket, configureSocket, connectSocket, requestSocket, sendSocket, socketState} from '@/realtime/socket'
import {appWindowHibernated} from '@/platform/app-window'
import {windowActive} from '@/platform/window-active'
import {useUserStore} from '@/user/store'
import {loadBasicData} from './basic-data'
import {router} from './router'
import {notifyAuthExpired} from './status'

const PATH_REPORT_DELAY = 1000
const ACTIVE_CHECK_DELAY = 600

/** 上报的路径：文件页里打开的文件按独立文件页上报 */
export function reportPath(path: string): string {
    return path.replace(/^\/manage\/file\/\d+\/(\d+)$/, '/single/file/$1')
}

async function checkConnection() {
    try {
        await get('users/socket/status', undefined, {checkNetwork: false})
        await requestSocket('handshake')
    } catch {
        const {token} = useUserStore()
        if (token) {
            connectSocket(token)
        }
    }
}

export function startRealtime(): void {
    const user = useUserStore()

    configureSocket({
        authExpired() {
            notifyAuthExpired()
        },
    })

    // App 应用窗口休眠时断开，唤醒后重连（openCount > 1 会重新拉数据）
    watch(() => user.userId > 0 && !appWindowHibernated.value && user.token, token => {
        if (token) {
            connectSocket(token)
        } else {
            closeSocket()
        }
    }, {immediate: true})

    watchDebounced(
        () => [router.currentRoute.value.path, socketState.openCount] as const,
        ([path]) => {
            if (user.userId > 0) {
                sendSocket('path', {path: reportPath(path)})
            }
        },
        {debounce: PATH_REPORT_DELAY, immediate: true},
    )

    watch(() => socketState.openCount, count => {
        if (count > 1) {
            loadBasicData()
        }
    })

    let checkTimer: ReturnType<typeof setTimeout> | undefined
    watch(windowActive, active => {
        clearTimeout(checkTimer)
        if (active && user.userId > 0) {
            checkTimer = setTimeout(checkConnection, ACTIVE_CHECK_DELAY)
        }
    })
}
