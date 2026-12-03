/**
 * 任务计划时间的小工具：快捷项、默认上下班时间、天数、显示文字，以及改时间前要不要让用户确认
 * 时间统一为 'YYYY-MM-DD HH:mm' 字符串（接口收发的格式）
 */
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import type {DateModel, DateShortcut} from '@/ui/date'
import {dayjs} from '@/utils/dayjs'
import type {Task} from './types'

export const TIME_FORMAT = 'YYYY-MM-DD HH:mm'

/** 系统没设置时的默认上下班时间 */
export const DEFAULT_WORK_TIME: [string, string] = ['09:00', '18:00']

/** 选择计划时间的快捷项：今天、明天、本周、本月、3 / 5 / 7 天（按服务器时间） */
export function timeShortcuts(): DateShortcut[] {
    const range = (end: () => ReturnType<typeof serverNow>) => () => [serverNow().startOf('day').toDate(), end().endOf('day').toDate()]
    return [
        {text: $L('今天'), value: range(() => serverNow())},
        {text: $L('明天'), value: range(() => serverNow().add(1, 'day'))},
        {text: $L('本周'), value: range(() => serverNow().endOf('week'))},
        {text: $L('本月'), value: range(() => serverNow().endOf('month'))},
        {text: $L('(*)天', 3), value: range(() => serverNow().add(2, 'day'))},
        {text: $L('(*)天', 5), value: range(() => serverNow().add(4, 'day'))},
        {text: $L('(*)天', 7), value: range(() => serverNow().add(6, 'day'))},
    ]
}

/** 日期选择的值 → [开始, 结束] 字符串；不完整时为 [] */
export function toTimes(value: DateModel): string[] {
    if (!Array.isArray(value) || value.length < 2) {
        return []
    }
    const [start, end] = value.map(item => dayjs(item))
    return start?.isValid() && end?.isValid() ? [start.format(TIME_FORMAT), end.format(TIME_FORMAT)] : []
}

/** 选的是整天（两端都是 00:00 或 23:59）时换成上下班时间 */
export function withWorkTime(times: string[], work: readonly string[] = DEFAULT_WORK_TIME): string[] {
    const wholeDay = /\s(00:00|23:59)$/
    if (times.length !== 2 || !wholeDay.test(times[0]!) || !wholeDay.test(times[1]!)) {
        return times
    }
    return [
        times[0]!.replace(wholeDay, ` ${work[0] ?? DEFAULT_WORK_TIME[0]}`),
        times[1]!.replace(wholeDay, ` ${work[1] ?? DEFAULT_WORK_TIME[1]}`),
    ]
}

/** 优先级的默认工期：从今天起 days 天（整天，再换成上下班时间）；不限时为 [] */
export function priorityTimes(days: number, work?: readonly string[]): string[] {
    if (!(days > 0)) {
        return []
    }
    const start = serverNow().startOf('day')
    return withWorkTime([start.format(TIME_FORMAT), start.add(days, 'day').format(TIME_FORMAT)], work)
}

/** 计划时间跨了几天（不足一天按一天），没有时间为 0 */
export function timesDays(times: readonly string[]): number {
    if (times.length !== 2 || !times[0] || !times[1]) {
        return 0
    }
    const days = Math.ceil(dayjs(times[1]).diff(times[0], 'day', true))
    return days > 0 ? days : 0
}

/** 时间段的简短文字：同一天只写一次日期；跨天时省掉 00:00、23:59 */
export function rangeText(start: string, end: string): string {
    const from = dayjs(start)
    const to = dayjs(end)
    if (from.format('YY/MM/DD') === to.format('YY/MM/DD')) {
        return `${from.format('YY/MM/DD HH:mm')} ~ ${to.format('HH:mm')}`
    }
    const text = `${from.format('YY/MM/DD HH:mm')} ~ ${to.format(from.year() === to.year() ? 'MM/DD HH:mm' : 'YY/MM/DD HH:mm')}`
    return text.replace(/( 00:00| 23:59)/g, '')
}

export interface TimesConfirm {
    title: string
    content: string
}

/**
 * 改任务时间前要让用户确认的情况：清除时间、主任务 / 子任务的时间会被同步修改；不用确认时为 null
 * times 为 [开始, 结束]，清除时为 []
 */
export function timesConfirm(tasks: readonly Task[], taskId: number, times: readonly string[]): TimesConfirm | null {
    const [start, end] = times
    const clearTip = $L('你确定要取消任务时间吗？')
    const task = tasks.find(item => item.id === taskId)
    if (!task) {
        return start ? null : {title: $L('温馨提示'), content: clearTip}
    }
    const unix = (time: string | null | undefined) => dayjs(time ?? undefined).unix()
    if (task.parent_id > 0) {
        const tip = (content: string) => ({title: $L('更新子任务'), content})
        if (!start) {
            return tip(clearTip)
        }
        const parent = tasks.find(item => item.id === task.parent_id)
        if (!parent) {
            return null
        }
        if (!parent.end_at) {
            return tip($L('主任务没有设置时间，设置子任务将同步设置主任务'))
        }
        if (unix(start) < unix(parent.start_at)) {
            return tip($L('新设置的子任务开始时间在主任务时间之外，修改后将同步修改主任务'))
        }
        if (unix(end) > unix(parent.end_at)) {
            return tip($L('新设置的子任务结束时间在主任务时间之外，修改后将同步修改主任务'))
        }
        return null
    }
    const tip = (content: string) => ({title: $L('更新主任务'), content})
    // 与主任务时间相同的子任务会跟着改，不用提示
    for (const sub of tasks) {
        if (sub.parent_id !== task.id || !sub.end_at) {
            continue
        }
        if (unix(task.start_at) === unix(sub.start_at) && unix(task.end_at) === unix(sub.end_at)) {
            continue
        }
        if (!start) {
            return tip($L('子任务（(*)）已设置时间，清除主任务时间后将同步清除子任务的时间', sub.name))
        }
        if (unix(start) > unix(sub.start_at)) {
            return tip($L('新设置的开始时间在子任务（(*)）时间之内，修改后将同步修改子任务', sub.name))
        }
        if (unix(end) < unix(sub.end_at)) {
            return tip($L('新设置的结束时间在子任务（(*)）时间之内，修改后将同步修改子任务', sub.name))
        }
    }
    return start ? null : tip(clearTip)
}
