/**
 * 收到的汇报未读数（写进导航角标 badges.report）
 * - 登录和重连后、WebSocket 推 unreadUpdate 时、打开汇报抽屉时、在抽屉里看过或标记过之后刷新
 * - 防抖：默认 1 秒内的多次刷新只拉一次；未登录时为 0
 */
import {get} from '@/api/client'
import {onBasicData} from '@/app/basic-data'
import {onSocket} from '@/realtime/socket'
import {useBadgeStore} from '@/shell/badges'
import {useUserStore} from '@/user/store'

declare module '@/realtime/socket' {
    interface SocketMessages {
        report: {action: string}
    }
}

const DEBOUNCE = 1000

let timer: ReturnType<typeof setTimeout> | undefined

async function load(): Promise<void> {
    const badges = useBadgeStore()
    if (useUserStore().userId <= 0) {
        badges.report = 0
        return
    }
    try {
        const {data} = await get<{total?: number}>('report/unread')
        badges.report = data.total ?? 0
    } catch (error) {
        console.warn('[report]', error)
    }
}

/** delay 毫秒后刷新未读数（期间再次调用重新计时） */
export function refreshReportUnread(delay = DEBOUNCE): void {
    clearTimeout(timer)
    timer = setTimeout(load, delay)
}

onBasicData(() => refreshReportUnread(0))
onSocket('report', ({action}) => {
    if (action === 'unreadUpdate') {
        refreshReportUnread()
    }
})
