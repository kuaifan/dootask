/**
 * 在线状态文字：在线 / 最后在线于刚刚、N 分钟前、N 小时前、今天 HH:mm、昨天 HH:mm、日期、很久以前
 * - 自己、机器人算在线（与头像上的在线点一致）
 * - line_at 是服务器时间，和 serverNow 比
 */
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import {dayjs, type Dayjs} from '@/utils/dayjs'
import type {UserBasic} from './basic'

export function onlineText(user: UserBasic, selfId: number, now: Dayjs = serverNow()): {online: boolean, text: string} {
    if (user.online || user.bot || user.userid === selfId) {
        return {online: true, text: $L('在线')}
    }
    return {online: false, text: lastOnline(user.line_at, now)}
}

function lastOnline(lineAt: string | null | undefined, now: Dayjs): string {
    const line = lineAt ? dayjs(lineAt) : null
    if (!line?.isValid()) {
        return $L('最后在线于(*)', $L('很久以前'))
    }
    const seconds = now.unix() - line.unix()
    if (seconds < 60) {
        return $L('最后在线于(*)', $L('刚刚'))
    }
    if (seconds < 3600) {
        return $L('最后在线于(*)分钟前', Math.floor(seconds / 60))
    }
    if (seconds < 3600 * 6) {
        return $L('最后在线于(*)小时前', Math.floor(seconds / 3600))
    }
    const lineYmd = line.format('YYYY-MM-DD')
    if (now.format('YYYY-MM-DD') === lineYmd) {
        return $L('最后在线于今天(*)', line.format('HH:mm'))
    }
    if (now.subtract(1, 'day').format('YYYY-MM-DD') === lineYmd) {
        return $L('最后在线于昨天(*)', line.format('HH:mm'))
    }
    if (seconds < 3600 * 24 * 365) {
        return $L('最后在线于(*)', lineYmd)
    }
    return $L('最后在线于(*)', $L('很久以前'))
}
