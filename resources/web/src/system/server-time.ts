/**
 * 服务器时间：服务器时区和本地不同时，界面上的"今天""逾期"等按服务器时间算
 */
import {dayjs, type Dayjs} from '@/utils/dayjs'

let timezone = ''
let difference = 0

/**
 * 本地比服务器快几小时（整点对齐，含夏令时变化）
 */
export function timezoneDifference(serverTimezone: string, now = new Date()): number {
    let parts: Intl.DateTimeFormatPart[]
    try {
        parts = new Intl.DateTimeFormat('en-US', {
            timeZone: serverTimezone,
            hourCycle: 'h23',
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
            hour: 'numeric',
        }).formatToParts(now)
    } catch {
        return 0
    }
    const part = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find(item => item.type === type)?.value)
    const server = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'))
    const local = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours())
    return Math.round((local - server) / 3_600_000)
}

/**
 * 设置服务器时区；不传则按已知时区重新计算（窗口回到前台时调用，跨过夏令时切换也能更正）
 */
export function updateServerTimezone(serverTimezone = timezone): void {
    timezone = serverTimezone
    difference = timezone ? timezoneDifference(timezone) : 0
}

/** 服务器当前时间 */
export function serverNow(): Dayjs {
    return difference ? dayjs().subtract(difference, 'hour') : dayjs()
}

/** 服务器时区和本地不同（界面上要额外显示服务器时间） */
export function hasTimezoneDifference(): boolean {
    return difference !== 0
}

/** 服务器时间字符串 → 本地毫秒时间戳（App 原生页按本地时间显示） */
export function serverTimeToMs(time: string | null | undefined): number {
    return time ? dayjs(time).add(difference, 'hour').valueOf() : 0
}

/** 本地毫秒时间戳 → 服务器时间字符串（serverTimeToMs 的反向） */
export function msToServerTime(ms: number): string {
    return dayjs(ms).subtract(difference, 'hour').format('YYYY-MM-DD HH:mm')
}
