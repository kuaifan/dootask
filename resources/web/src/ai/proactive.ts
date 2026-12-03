/**
 * AI 主动消息（api/proactive/*）：到点由 AI 助手私聊发简报、汇报草稿、自定义事项
 * - 定时事项提议卡点「创建」时建自定义项；仪表盘「AI 今日」卡取今天的晨间简报
 */
import {get, post} from '@/api/client'
import {$L} from '@/i18n'

export interface ProactiveSchedule {
    repeat: 'daily' | 'workday' | 'weekly'
    /** weekly 时的星期，1（周一）–7（周日） */
    days: number[]
    /** HH:mm */
    time: string
}

export interface ProactiveCustom {
    id: number
    title: string
    prompt: string
    schedule: ProactiveSchedule
    enabled: boolean
}

/** 仪表盘「AI 今日」：sent 已发简报、empty 今天没事、off 简报关着、hidden 不显示 */
export interface ProactiveToday {
    state: 'sent' | 'empty' | 'off' | 'hidden'
    headline?: string
    counts?: {tasks: number, overdue: number, mentions: number, todos: number} | null
    msg_id?: number
    dialog_id?: number
}

export async function saveProactiveCustom(item: Omit<ProactiveCustom, 'id'>): Promise<ProactiveCustom> {
    const {data} = await post<ProactiveCustom>('proactive/custom/save', {...item, enabled: item.enabled ? 1 : 0})
    return data
}

/** 开关内置项、自定义项（id），或 key=all 暂停 / 恢复全部；返回最新的暂停状态 */
export async function toggleProactive(key: string, enabled: boolean): Promise<{paused: boolean}> {
    const {data} = await post<{paused: boolean}>('proactive/toggle', {key, enabled: enabled ? 1 : 0})
    return data
}

export async function loadProactiveToday(): Promise<ProactiveToday> {
    const {data} = await get<ProactiveToday>('proactive/today')
    return data
}

/** 周期的文字：每天 09:00、工作日 18:00、周一 周三 09:30 */
export function scheduleText(schedule: ProactiveSchedule): string {
    if (schedule.repeat !== 'weekly') {
        return `${schedule.repeat === 'daily' ? $L('每天') : $L('工作日')} ${schedule.time}`
    }
    const weekdays = [$L('周一'), $L('周二'), $L('周三'), $L('周四'), $L('周五'), $L('周六'), $L('周日')]
    const days = schedule.days.filter(day => day >= 1 && day <= 7).map(day => weekdays[day - 1])
    return [...days, schedule.time].join(' ')
}

/** 主动消息来自哪一项：内置项的名称，自定义项的标题 */
export function proactiveSource(proactive: {key: string, title?: string}): string {
    const names: Record<string, string> = {
        morning_brief: $L('晨间简报'),
        day_wrap: $L('下班收尾'),
        weekly_draft: $L('周报草稿'),
        followup: $L('跟进我派出的事'),
        project_weekly: $L('项目周报'),
        project_risk: $L('风险巡检'),
        project_answer: $L('群里有问必答'),
    }
    return proactive.key === 'custom' ? proactive.title || $L('自定义事项') : names[proactive.key] ?? ''
}

/** 开关主动消息时用的 key：内置项为 key，自定义项为 id */
export function proactiveToggleKey(proactive: {key: string, trigger_id: number}): string {
    return proactive.key === 'custom' ? String(proactive.trigger_id) : proactive.key
}
