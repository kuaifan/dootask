/**
 * 汇报列表的显示规则
 * - 标题末尾最多两段 [...] 是周期，列表里拆开：标题去掉它们，时间列显示"后一段 (前一段)"（前一段外层的括号去掉）
 */
import {$L} from '@/i18n'
import type {ReportItem, ReportType} from './types'

const PERIOD_PATTERN = /(?:\[([^[\]]*)\]\s*)?(?:\[([^[\]]*)\]\s*)?$/

function unwrap(text: string | undefined): string {
    return (text ?? '').replace(/^\s*\((.*)\)\s*$/, '$1')
}

/** 去掉末尾周期的标题 */
export function reportTitle(title: string): string {
    return title.replace(/(\[([^[\]]*)\]\s*){0,2}$/, '')
}

/** 从标题里取周期，没有时为空串 */
export function reportPeriod(title: string): string {
    const match = title.match(PERIOD_PATTERN)
    const secondLast = unwrap(match?.[1])
    const last = unwrap(match?.[2])
    if (last && secondLast) {
        return `${last} (${secondLast})`
    }
    return last || secondLast
}

export function reportTypeLabel(type: ReportType): string {
    return type === 'daily' ? $L('日报') : $L('周报')
}

/** 我是否还没读这份收到的汇报 */
export function reportUnread(report: Pick<ReportItem, 'receives_user'>, userid: number): boolean {
    return report.receives_user.some(item => item.userid === userid && item.pivot.read === 0)
}

/** 列表筛选条件：没选汇报时间时不带这一项 */
export function searchKeys<T extends {created_at: string[]}>(keys: T): Omit<T, 'created_at'> & {created_at?: string[]} {
    const {created_at, ...rest} = keys
    return created_at.length === 2 ? {...rest, created_at: [...created_at]} : rest
}
