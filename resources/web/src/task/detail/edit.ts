/**
 * 任务详情里的小工具：截止时间文字、重复周期、延期快捷项与延期后的结束时间、暂停失焦保存的开关
 */
import type {InjectionKey, Ref} from 'vue'
import {dayjs, type Dayjs} from '@/utils/dayjs'

/**
 * 暂停失焦保存：TaskDetail 提供，子任务行读取（独立页问「放弃修改」时，确认框抢走焦点不能顺手保存了）
 * 用 ref 而不是 props：聚焦、失焦是同步发生的，props 要等重新渲染才更新
 */
export const BLUR_SAVE_PAUSED: InjectionKey<Ref<boolean>> = Symbol('taskBlurSavePaused')

/** 计划时间的完整文字（带四位年份）：同一天只写一次日期；跨天时省掉 00:00、23:59 */
export function fullRangeText(start: string, end: string): string {
    const from = dayjs(start)
    const to = dayjs(end)
    if (from.format('YYYY/MM/DD') === to.format('YYYY/MM/DD')) {
        return `${from.format('YYYY/MM/DD HH:mm')} ~ ${to.format('HH:mm')}`
    }
    const text = `${from.format('YYYY/MM/DD HH:mm')} ~ ${to.format(from.year() === to.year() ? 'MM/DD HH:mm' : 'YYYY/MM/DD HH:mm')}`
    return text.replace(/( 00:00| 23:59)/g, '')
}

/** 重复周期选项（label 为原文，显示时再翻译）；数字为自定义的天数 */
export const LOOPS: ReadonlyArray<{key: string, label: string}> = [
    {key: 'never', label: '从不'},
    {key: 'day', label: '每天'},
    {key: 'weekdays', label: '工作日'},
    {key: 'week', label: '每周'},
    {key: 'twoweeks', label: '每两周'},
    {key: 'month', label: '每月'},
    {key: 'year', label: '每年'},
    {key: 'custom', label: '自定义'},
]

/** 有设置重复周期（不是空也不是「从不」） */
export function hasLoop(loop: string | null | undefined): boolean {
    return !!loop && loop !== 'never'
}

/** 自定义周期的天数，不是数字为 0 */
export function loopDays(loop: string | null | undefined): number {
    return /^\d+$/.test(loop ?? '') ? Number(loop) : 0
}

export type DelayType = 'hour' | 'day'

export interface DelayQuick {
    time: number
    type: DelayType
    /** 固定天数的快捷项为天数，其余为原文名称 */
    days?: number
    name?: string
}

const round2 = (value: number) => Math.round(value * 100) / 100

/**
 * 延期的快捷项：今天下班前、明天下班前（已经过了的不显示），再加 1 / 2 / 3 / 5 天
 * offTime 为下班时间（'HH:mm'），now 为现在（服务器时间）
 */
export function delayQuicks(endAt: string, offTime: string, now: Dayjs): DelayQuick[] {
    const offDuty = dayjs(`${now.format('YYYY-MM-DD')} ${offTime}`)
    const end = dayjs(endAt)
    const list: DelayQuick[] = []
    const hours = round2(offDuty.diff(end, 'hour', true))
    if (hours > 0) {
        list.push(hours >= 24 ? {time: round2(hours / 24), type: 'day', name: '今天下班前'} : {time: hours, type: 'hour', name: '今天下班前'})
    }
    const days = round2(offDuty.diff(end.subtract(1, 'day'), 'day', true))
    if (days > 0) {
        list.push({time: days, type: 'day', name: '明天下班前'})
    }
    return [...list, ...[1, 2, 3, 5].map(day => ({time: day, type: 'day' as const, days: day}))]
}

/** 延期后的结束时间（接口格式） */
export function delayEnd(endAt: string, type: DelayType, time: number): string {
    const minutes = type === 'day' ? time * 24 * 60 : time * 60
    return dayjs(endAt).add(minutes, 'minute').format('YYYY-MM-DD HH:mm:ss')
}
