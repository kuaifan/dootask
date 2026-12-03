/**
 * 日历的展示规则（不依赖日历库，便于单测）
 * - 只显示未归档、有截止时间、我负责的任务；刚勾完成的暂时留着
 * - 跨过今天整天的任务显示为全天事件，其余按时间段显示
 * - 标题前缀依次为 [超期]、[工作流状态]、[子任务]、[+N]（我的子任务数）
 * - 颜色：任务背景色（没有时浅蓝混色）+ 优先级色左边框；已完成灰色；超期红字浅红底。底色必须不透明，否则长条会被网格线切成一段段
 */
import type {EventObject} from 'tui-calendar-hi'
import {$L} from '@/i18n'
import {taskBgColor} from '@/task/colors'
import {mergeSubTasks, type DisplayTask} from '@/task/rules'
import {TIME_FORMAT} from '@/task/times'
import type {Task} from '@/task/types'
import {dayjs, type Dayjs} from '@/utils/dayjs'

export type CalendarView = 'day' | 'week' | 'month'

export const CALENDAR_VIEWS: readonly CalendarView[] = ['day', 'week', 'month']

/** 周日开头的星期名 */
export function dayNames(): [string, string, string, string, string, string, string] {
    return [$L('[weekday].日'), $L('[weekday].一'), $L('[weekday].二'), $L('[weekday].三'), $L('[weekday].四'), $L('[weekday].五'), $L('[weekday].六')]
}

/** 要显示的任务（主任务带上自己的子任务） */
export function calendarTasks(tasks: readonly Task[], completeTemps: readonly number[], findTask: (id: number) => Task | undefined): DisplayTask[] {
    const list = tasks.filter(task => !task.archived_at
        && !!task.end_at
        && task.owner === 1
        && (!task.complete_at || completeTemps.includes(task.id)))
    return mergeSubTasks(list, findTask)
}

export function eventTitle(task: DisplayTask): string {
    let title = task.name
    if (task.sub_my.length > 0) {
        title = `[+${task.sub_my.length}] ${title}`
    }
    if (task.sub_top) {
        title = `[${$L('子任务')}] ${title}`
    }
    if (task.flow_item_name) {
        title = `[${task.flow_item_name}] ${title}`
    }
    if (task.overdue) {
        title = `[${$L('超期')}] ${title}`
    }
    return title
}

function eventColors(task: DisplayTask): {color: string, backgroundColor: string, borderColor: string} {
    if (task.complete_at) {
        return {
            color: 'var(--color-text-4)',
            backgroundColor: 'color-mix(in srgb, var(--color-text) 6%, var(--color-surface))',
            borderColor: 'var(--color-separator)',
        }
    }
    const backgroundColor = taskBgColor(task.color)
        || (task.overdue ? 'color-mix(in srgb, var(--color-danger) 10%, var(--color-surface))' : 'color-mix(in srgb, var(--color-info) 12%, var(--color-surface))')
    return {
        color: task.overdue ? 'var(--color-danger-text)' : 'var(--color-text-2)',
        backgroundColor,
        borderColor: task.p_color || backgroundColor,
    }
}

export function toEvents(list: readonly DisplayTask[], now: Dayjs): EventObject[] {
    const dayStart = now.startOf('day').add(1, 'second')
    const dayEnd = now.endOf('day').subtract(1, 'second')
    return list.map(task => {
        const start = dayjs(task.start_at || task.end_at)
        const end = dayjs(task.end_at)
        const isAllday = start.isBefore(dayStart) && end.isAfter(dayEnd)
        return {
            id: String(task.id),
            calendarId: String(task.project_id),
            title: eventTitle(task),
            isAllday,
            category: isAllday ? 'allday' : 'time',
            start: start.toDate(),
            end: end.toDate(),
            ...eventColors(task),
            raw: task,
        }
    })
}

/** 页头范围文字：月 YYYY.MM、日 YYYY.MM.DD、周 YYYY.MM.DD ~ MM.DD（跨年两头带年份） */
export function rangeText(view: CalendarView, date: Dayjs, start: Dayjs, end: Dayjs): string {
    if (view === 'month') {
        return date.format('YYYY.MM')
    }
    if (view === 'day') {
        return date.format('YYYY.MM.DD')
    }
    return `${start.format('YYYY.MM.DD')} ~ ${end.format(start.year() === end.year() ? 'MM.DD' : 'YYYY.MM.DD')}`
}

/** 拖选的时间段 → [开始, 结束]；月视图按整天 */
export function selectionTimes(start: Date, end: Date, view: CalendarView): string[] {
    const range = [dayjs(start), dayjs(end)]
    return (view === 'month' ? range.map(item => item.startOf('day')) : range).map(item => item.format(TIME_FORMAT))
}

/** 日历库的时间（Date、字符串、时间戳或它自己的 TZDate） */
type DateLike = Date | string | number | {toDate: () => Date}

function toDayjs(value: DateLike): Dayjs {
    return dayjs(typeof value === 'object' && !(value instanceof Date) ? value.toDate() : value)
}

/** 拖动后的新时间；与原时间相差不到 1 分钟时为 null（不提交） */
export function movedTimes(task: Pick<Task, 'start_at' | 'end_at'>, changes: {start?: DateLike, end?: DateLike}): string[] | null {
    const oldStart = dayjs(task.start_at)
    const oldEnd = dayjs(task.end_at)
    const start = changes.start ? toDayjs(changes.start) : oldStart
    const end = changes.end ? toDayjs(changes.end) : oldEnd
    if (start.isSame(oldStart, 'minute') && end.isSame(oldEnd, 'minute')) {
        return null
    }
    return [start.format(TIME_FORMAT), end.format(TIME_FORMAT)]
}
