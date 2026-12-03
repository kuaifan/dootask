/**
 * 全局状态：登录失效、网络异常、全局加载圈（界面在第 1.5 步的全局浮层里显示）
 */
import {reactive} from 'vue'

export const appStatus = reactive({
    /** 登录失效的提示文字，有值时弹登录失效框 */
    authExpired: '',
    /** 网络异常的提示文字 */
    networkError: '',
    /** 正在显示加载圈的请求数 */
    spinning: 0,
})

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
