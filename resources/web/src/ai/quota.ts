import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'

/**
 * 回复下面的剩余次数（找 AI 员工、AI 助手）：有上限且快用完时服务端才给 left；只在当天的回复下面显示
 * 进行中、不是发起人等由调用方判断
 */
export function quotaText(left: number | null | undefined, createdAt: string | null | undefined): string {
    if (left === undefined || left === null || createdAt?.slice(0, 10) !== serverNow().format('YYYY-MM-DD')) {
        return ''
    }
    return left > 0 ? $L('今天还能找 TA (*) 次', left) : $L('今天找 TA 的次数已用完')
}
