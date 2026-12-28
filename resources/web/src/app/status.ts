/**
 * 全局状态：登录失效、网络异常、全局加载圈（界面在第 1.5 步的全局浮层里显示）
 */
import {reactive} from 'vue'
import {$L} from '@/i18n'
import {useUserStore} from '@/user/store'

export const appStatus = reactive({
    /** 登录失效的提示文字，有值时弹登录失效框 */
    authExpired: '',
    /** 网络异常的提示文字 */
    networkError: '',
    /** 正在显示加载圈的请求数 */
    spinning: 0,
})

/**
 * 统一处理登录失效（HTTP ret=-1 与 WebSocket No member 共用收口）：
 * 清空当前登录态，并在尚未展示失效提示时设置文案（避免重复弹窗）
 */
export function notifyAuthExpired(msg?: string, notify = true): void {
    useUserStore().expire()
    if (notify && !appStatus.authExpired) {
        appStatus.authExpired = msg || $L('请登录后继续...')
    }
}

interface SpinnerTicket {
    shown: boolean
    timer: ReturnType<typeof setTimeout>
}

// 按开始先后排队，结束一个取走最早的一个
const tickets: SpinnerTicket[] = []

/** 显示加载圈，delay 毫秒内结束的不显示 */
export function showSpinner(delay: number): void {
    const ticket: SpinnerTicket = {
        shown: false,
        timer: setTimeout(() => {
            ticket.shown = true
            appStatus.spinning++
        }, delay),
    }
    tickets.push(ticket)
}

export function hideSpinner(): void {
    const ticket = tickets.shift()
    if (!ticket) {
        return
    }
    clearTimeout(ticket.timer)
    if (ticket.shown) {
        appStatus.spinning--
    }
}
