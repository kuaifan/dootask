/**
 * 任务到期倒计时（看板卡片、表格行）：一周内显示剩余 / 超出时长，更远的显示日期；按服务器时间每秒走一次
 */
import {onScopeDispose, shallowRef} from 'vue'
import {createSharedComposable} from '@vueuse/core'
import {formatDialogTime} from '@/dialog/list'
import {serverNow} from '@/system/server-time'
import {dayjs, type Dayjs} from '@/utils/dayjs'

const DAY = 86400
const WEEK = DAY * 7

const pad = (value: number) => String(value).padStart(2, '0')

/** 秒数转时长：1d,02h / 01:02:03 / 02:03 / 03s，负数带 - */
export function formatDuration(seconds: number): string {
    const sign = seconds < 0 ? '-' : ''
    const total = Math.abs(seconds)
    const days = Math.floor(total / DAY)
    const hours = Math.floor(total % DAY / 3600)
    const minutes = Math.floor(total % 3600 / 60)
    const secs = Math.floor(total % 60)
    if (days > 0) {
        if (hours > 0) {
            return `${sign}${days}d,${pad(hours)}h`
        }
        if (minutes > 0) {
            return `${sign}${days}d,${pad(minutes)}min`
        }
        return secs > 0 ? `${sign}${days}d,${pad(secs)}s` : `${sign}${days}d`
    }
    if (hours > 0) {
        return `${sign}${pad(hours)}:${pad(minutes)}:${pad(secs)}`
    }
    if (minutes > 0) {
        return `${sign}${pad(minutes)}:${pad(secs)}`
    }
    return `${sign}${pad(secs)}s`
}

/** 到期倒计时：正好到点 0s，一周内为时长，否则按今天 / 昨天 / 今年 / 更早显示日期 */
export function formatCountdown(end: string, now: Dayjs): string {
    const diff = dayjs(end).diff(now, 'second')
    if (diff === 0) {
        return '0s'
    }
    return Math.abs(diff) < WEEK ? formatDuration(diff) : formatDialogTime(end, now)
}

/** 每秒更新的服务器时间（所有倒计时共用一个定时器） */
export const useSecondClock = createSharedComposable(() => {
    const now = shallowRef(serverNow())
    const timer = setInterval(() => now.value = serverNow(), 1000)
    onScopeDispose(() => clearInterval(timer))
    return now
})

/** 模板里用：countdown(task.end_at) */
export function useCountdown() {
    const now = useSecondClock()
    return (end: string) => formatCountdown(end, now.value)
}
