/**
 * 签到的展示与提交规则（不依赖组件，便于单测）
 * - 签到记录（users/checkin/list）：每天一条，section 为各时段 [上班, 下班?]
 * - 最近记录取今天往前 5 天，没有记录的当天为未签到
 * - 月历 6 行 × 7 列，周日开头
 * - 提交设备只保留格式正确的 MAC
 */
import type {Dayjs} from '@/utils/dayjs'

export interface CheckinDay {
    /** YYYY-MM-DD */
    date: string
    section: [string, string?][]
}

export interface CheckinDevice {
    mac: string
    remark: string
}

export interface CalendarCell {
    date: string
    day: number
    today: boolean
    inMonth: boolean
}

const DATE_FORMAT = 'YYYY-MM-DD'
const MAC_PATTERN = /^[A-Fa-f\d]{2}(:[A-Fa-f\d]{2}){5}$/

/** 一天的各时段，每段「上班 - 下班」，没有下班时间为 none */
export function sectionLines(day: CheckinDay | undefined): string[] {
    return day?.section.map(([start, end]) => `${start} - ${end || 'none'}`) ?? []
}

export function latelyDays(list: readonly CheckinDay[], today: Dayjs, count = 5): CheckinDay[] {
    return Array.from({length: count}, (_, index) => {
        const date = today.subtract(index, 'day').format(DATE_FORMAT)
        return list.find(item => item.date === date) ?? {date, section: []}
    })
}

/** month 所在月的月历格子 */
export function calendarCells(month: Dayjs, today: Dayjs): CalendarCell[][] {
    const first = month.startOf('month')
    const start = first.subtract(first.day(), 'day')
    const todayText = today.format(DATE_FORMAT)
    return Array.from({length: 6}, (_, row) => Array.from({length: 7}, (_, col) => {
        const date = start.add(row * 7 + col, 'day')
        const text = date.format(DATE_FORMAT)
        return {date: text, day: date.date(), today: text === todayText, inMonth: date.month() === first.month()}
    }))
}

export function cleanDevices(list: readonly CheckinDevice[]): CheckinDevice[] {
    return list
        .map(({mac, remark}) => ({mac: mac.trim(), remark: remark.trim()}))
        .filter(({mac}) => MAC_PATTERN.test(mac))
}
