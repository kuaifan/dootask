/**
 * 日期 / 时间选择共用的小工具：值的解析、与日历日期的互转、按界面语言的月份 / 年份文字
 */
import {CalendarDate, type DateValue} from '@internationalized/date'
import {htmlLang, languageName} from '@/i18n/language'
import {dayjs, type Dayjs} from '@/utils/dayjs'

/** 日期选择的值：Date，或按 value-format 输出的字符串；范围为 [开始, 结束] */
export type DateModel = Date | string | number | null | undefined | (Date | string | number)[]

/** 快捷项：点了直接填 value() 的结果（范围类型返回 [开始, 结束]） */
export interface DateShortcut {
    text: string
    value: () => Date | string | number | (Date | string | number)[]
}

/** 界面语言 → Intl 用的语言代码 */
export const LOCALE = htmlLang(languageName)

/** Date / 时间戳 / 日期字符串 → dayjs；空值与无法识别的值为 null。传 format 时按该格式解析字符串 */
export function parseDate(value: Date | string | number | null | undefined, format?: string): Dayjs | null {
    if (value === '' || value === null || value === undefined) {
        return null
    }
    const date = format && typeof value === 'string' ? dayjs(value, format) : dayjs(value)
    return date.isValid() ? date : null
}

/** 'H:mm' / 'HH:mm:ss' → 'HH:mm'；无法识别为 '' */
export function parseTime(value: unknown): string {
    const match = /^(\d{1,2}):(\d{1,2})/.exec(String(value ?? '').trim())
    if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
        return ''
    }
    return `${match[1].padStart(2, '0')}:${match[2].padStart(2, '0')}`
}

export function pad(number: number): string {
    return String(number).padStart(2, '0')
}

export function toCalendarDate(date: Dayjs): CalendarDate {
    return new CalendarDate(date.year(), date.month() + 1, date.date())
}

export function fromCalendarDate(date: DateValue): Dayjs {
    return dayjs(new Date(date.year, date.month - 1, date.day))
}

function format(date: DateValue, options: Intl.DateTimeFormatOptions): string {
    return new Intl.DateTimeFormat(LOCALE, options).format(new Date(date.year, date.month - 1, date.day))
}

/** 2026年11月 / November 2026 */
export function monthTitle(date: DateValue): string {
    return format(date, {year: 'numeric', month: 'long'})
}

/** 2026年 / 2026 */
export function yearTitle(date: DateValue): string {
    return format(date, {year: 'numeric'})
}

/** 11月 / Nov */
export function monthShort(date: DateValue): string {
    return format(date, {month: 'short'})
}
