/**
 * 甘特图的纯计算：任务行、日期 / 月份格、时间条位置、拖动后的时间、缩放与定位
 * - 横向位置以「今天 0 点」为原点：offset 是视图左边缘离原点的像素，dayWidth 是一天的宽度
 * - 没有开始 / 结束时间的任务也有占位：从创建当天 0 点开始，至少到当天结束
 */
import {dayjs, type Dayjs} from '@/utils/dayjs'
import type {Task} from '@/task/types'

export const DAY_MS = 86400000

export const MIN_DAY_WIDTH = 24
export const MAX_DAY_WIDTH = 600
export const DEFAULT_DAY_WIDTH = 80
/** 日宽大于这个时日期下面显示星期 */
export const WEEK_VISIBLE_WIDTH = 46

export interface TimeRange {
    start: number
    end: number
}

export interface GanttRow {
    id: number
    label: string
    complete: boolean
    overdue: boolean
    /** 没有设置时间（只是占位） */
    notime: boolean
    /** 优先级颜色 */
    color?: string
    /** 任务原本的时间 */
    origin: TimeRange
    /** 当前显示的时间（有未保存的修改时是改后的） */
    time: TimeRange
}

/** 任务的时间段：没有时间时从创建当天开始；开始结束相同时延到当天结束；至少一分钟 */
export function taskTimeRange(task: Pick<Task, 'start_at' | 'end_at' | 'created_at'>): TimeRange {
    const start = task.start_at ? dayjs(task.start_at) : dayjs(task.created_at).startOf('day')
    let end = task.end_at ? dayjs(task.end_at) : start
    if (end.valueOf() === start.valueOf()) {
        end = end.endOf('day')
    }
    return {start: start.valueOf(), end: Math.max(end.valueOf(), start.valueOf() + 60000)}
}

export function ganttRow(task: Task, edited?: TimeRange): GanttRow {
    const origin = taskTimeRange(task)
    return {
        id: task.id,
        label: task.name,
        complete: !!task.complete_at,
        overdue: !!task.overdue,
        notime: !task.start_at || !task.end_at,
        color: task.p_color || undefined,
        origin,
        time: edited ?? origin,
    }
}

/** 改动超过 1 秒才算改了 */
export function timeChanged(a: TimeRange, b: TimeRange): boolean {
    return Math.abs(a.start - b.start) > 1000 || Math.abs(a.end - b.end) > 1000
}

export interface DateCell {
    key: number
    left: number
    width: number
    day: number
    /** 0 为星期日 */
    weekday: number
}

/** 可见范围内的日期格 */
export function dateCells(origin: Dayjs, offset: number, dayWidth: number, viewWidth: number): DateCell[] {
    const first = Math.floor(offset / dayWidth)
    const last = Math.ceil((offset + viewWidth) / dayWidth)
    const cells: DateCell[] = []
    for (let index = first; index < last; index++) {
        const date = origin.add(index, 'day')
        cells.push({key: index, left: index * dayWidth - offset, width: dayWidth, day: date.date(), weekday: date.day()})
    }
    return cells
}

export interface MonthCell {
    key: string
    left: number
    width: number
    label: string
}

/** 可见范围内的月份格：第一个从视图左边缘开始 */
export function monthCells(origin: Dayjs, offset: number, dayWidth: number, viewWidth: number): MonthCell[] {
    const cells: MonthCell[] = []
    const right = offset + viewWidth
    let month = origin.add(Math.floor(offset / dayWidth), 'day').startOf('month')
    while (true) {
        const startIndex = month.diff(origin, 'day')
        const next = month.add(1, 'month')
        const endIndex = next.diff(origin, 'day')
        const left = Math.max(startIndex * dayWidth, offset)
        if (left >= right) {
            break
        }
        cells.push({key: month.format('YYYY-MM'), left: left - offset, width: endIndex * dayWidth - left, label: month.format('YYYY-MM')})
        month = next
    }
    return cells
}

export interface BarBox {
    left: number
    width: number
    /** 条的左 / 右端在视图外时往里缩进，让标题留在可见处 */
    paddingLeft: number
    paddingRight: number
}

/** 时间条的位置；离视图太远的夹到视图附近，避免超大的数值 */
export function barBox(time: TimeRange, originMs: number, offset: number, dayWidth: number, viewWidth: number): BarBox {
    const left = (time.start - originMs) / DAY_MS * dayWidth - offset
    const width = Math.max(10, (time.end - time.start) / DAY_MS * dayWidth)
    return {
        left: Math.min(Math.max(left, width * -1.2), viewWidth * 1.2),
        width,
        paddingLeft: left < 0 && -left < width ? -left : 0,
        paddingRight: left + width > viewWidth && left < viewWidth ? left + width - viewWidth : 0,
    }
}

export type DragMode = 'move' | 'start' | 'end'

/** 拖动 dx 像素后的时间；拖两端时开始不能晚于结束（返回 null） */
export function dragTime(time: TimeRange, mode: DragMode, dx: number, dayWidth: number): TimeRange | null {
    const delta = Math.round(dx / dayWidth * DAY_MS)
    if (mode === 'move') {
        return {start: time.start + delta, end: time.end + delta}
    }
    const next = mode === 'start' ? {start: time.start + delta, end: time.end} : {start: time.start, end: time.end + delta}
    return next.end - next.start >= 60000 ? next : null
}

export function clampDayWidth(width: number): number {
    return Math.min(MAX_DAY_WIDTH, Math.max(MIN_DAY_WIDTH, width))
}

/** 以视图里 x 处为中心缩放后的 offset（x 处对应的时间不变） */
export function zoomOffset(offset: number, x: number, from: number, to: number): number {
    return (offset + x) * (to / from) - x
}

/** 定位到时间条：开始处离视图左边缘一天 */
export function locateOffset(start: number, originMs: number, dayWidth: number): number {
    return (start - originMs) / DAY_MS * dayWidth - dayWidth
}
