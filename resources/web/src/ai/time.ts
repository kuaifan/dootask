/**
 * AI 助手里的时间显示
 * - 回复时间：今天 HH:mm、本周（周一开始）星期 + HH:mm、今年 MM-DD HH:mm、更早 YYYY-MM-DD
 * - 历史会话：今天 / 昨天 + HH:mm、今年 MM-DD HH:mm、更早 YYYY-MM-DD HH:mm
 */
import type {Dayjs} from 'dayjs'
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import {LOCALE} from '@/ui/date'
import {dayjs} from '@/utils/dayjs'

export function formatReplyTime(value: string | null, now: Dayjs = serverNow()): string {
    const time = value ? dayjs(value) : null
    if (!time?.isValid()) {
        return ''
    }
    if (time.isSame(now, 'day')) {
        return time.format('HH:mm')
    }
    const monday = now.startOf('day').subtract((now.day() + 6) % 7, 'day')
    if (!time.isBefore(monday) && time.isBefore(now)) {
        const weekday = new Intl.DateTimeFormat(LOCALE, {weekday: 'short'}).format(time.toDate())
        return `${weekday} ${time.format('HH:mm')}`
    }
    return time.format(time.isSame(now, 'year') ? 'MM-DD HH:mm' : 'YYYY-MM-DD')
}

export function formatSessionTime(value: string | null, now: Dayjs = serverNow()): string {
    const time = value ? dayjs(value) : null
    if (!time?.isValid()) {
        return ''
    }
    if (time.isSame(now, 'day')) {
        return `${$L('今天')} ${time.format('HH:mm')}`
    }
    if (time.isSame(now.subtract(1, 'day'), 'day')) {
        return `${$L('昨天')} ${time.format('HH:mm')}`
    }
    return time.format(time.isSame(now, 'year') ? 'MM-DD HH:mm' : 'YYYY-MM-DD HH:mm')
}
