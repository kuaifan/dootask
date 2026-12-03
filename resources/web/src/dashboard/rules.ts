/**
 * 仪表盘的纯规则：分组标题、截止 / 完成时间文案、问候语、副标题摘要、默认收起策略
 * 时间一律传服务器时间（serverNow / taskStore.now），任务里的时间串按服务器时区存
 */
import {$L} from '@/i18n'
import type {Task} from '@/task/types'
import {dayjs, type Dayjs} from '@/utils/dayjs'

/** 列表布局的分组；四象限只用前三个和 assist */
export type GroupType = 'overdue' | 'today' | 'todo' | 'upcoming' | 'assist' | 'completed'

export function groupTitle(type: GroupType): string {
    switch (type) {
        case 'overdue':
            return $L('已超期')
        case 'today':
            return $L('今日到期')
        case 'todo':
            return $L('待完成')
        case 'upcoming':
            return $L('待开始')
        case 'assist':
            return $L('我协助的')
        case 'completed':
            return $L('本周完成')
    }
}

/** 列表布局里展开后没有任务时的提示（临时完成的任务被放掉后会出现） */
export function groupEmptyText(type: GroupType): string {
    switch (type) {
        case 'overdue':
            return $L('暂无已超期任务')
        case 'today':
            return $L('暂无今日到期任务')
        case 'todo':
            return $L('暂无待完成任务')
        case 'upcoming':
            return $L('暂无待开始任务')
        case 'assist':
            return $L('暂无协助的任务')
        default:
            return $L('暂无任务')
    }
}

/** 四象限空象限的提示 */
export function quadEmptyText(type: GroupType): string {
    switch (type) {
        case 'overdue':
            return $L('没有超期任务，保持住')
        case 'today':
            return $L('今日无到期任务')
        case 'todo':
            return $L('暂无待完成任务')
        case 'assist':
            return $L('暂无协助的任务')
        default:
            return $L('暂无任务')
    }
}

export type DeadlineTone = 'overdue' | 'today' | ''

/** 截止时间的状态：已过 → overdue，今天内 → today */
export function deadlineTone(endAt: string | null | undefined, now: Dayjs): DeadlineTone {
    if (!endAt) {
        return ''
    }
    const end = dayjs(endAt)
    if (!end.isAfter(now)) {
        return 'overdue'
    }
    return end.isSame(now, 'day') ? 'today' : ''
}

/** 截止时间文案：逾期 N 天 / 逾期 N 小时 / 今天 HH:mm / 明天 HH:mm / MM-DD / YYYY-MM-DD */
export function deadlineText(endAt: string | null | undefined, now: Dayjs): string {
    if (!endAt) {
        return ''
    }
    const end = dayjs(endAt)
    if (!end.isAfter(now)) {
        const days = now.startOf('day').diff(end.startOf('day'), 'day')
        if (days > 0) {
            return $L('逾期 (*) 天', days)
        }
        return $L('逾期 (*) 小时', Math.max(now.diff(end, 'hour'), 1))
    }
    if (end.isSame(now, 'day')) {
        return `${$L('今天')} ${end.format('HH:mm')}`
    }
    if (end.isSame(now.add(1, 'day'), 'day')) {
        return `${$L('明天')} ${end.format('HH:mm')}`
    }
    return end.year() === now.year() ? end.format('MM-DD') : end.format('YYYY-MM-DD')
}

/** 完成时间文案：今天 HH:mm / 昨天 HH:mm / M月D日 HH:mm */
export function completedText(completeAt: string | null | undefined, now: Dayjs): string {
    if (!completeAt) {
        return ''
    }
    const date = dayjs(completeAt)
    const time = date.format('HH:mm')
    if (date.isSame(now, 'day')) {
        return `${$L('今天')} ${time}`
    }
    if (date.isSame(now.subtract(1, 'day'), 'day')) {
        return `${$L('昨天')} ${time}`
    }
    return `${$L('(*)月(*)日', date.month() + 1, date.date())} ${time}`
}

/** 头部日期：11月16日 周一 */
export function dayText(now: Dayjs): string {
    const weeks = [$L('周日'), $L('周一'), $L('周二'), $L('周三'), $L('周四'), $L('周五'), $L('周六')]
    return `${$L('(*)月(*)日', now.month() + 1, now.date())} ${weeks[now.day()]}`
}

/** 问候语：系统设了欢迎语用欢迎语（{username} 换成昵称），否则按服务器时间的时段问候 */
export function greeting(now: Dayjs, nickname: string, welcome?: string | null): string {
    if (welcome) {
        return $L(welcome).replace(/\{username}/g, nickname)
    }
    const hour = now.hour()
    if (hour < 5) {
        return $L('夜深了，(*)', nickname)
    }
    if (hour < 11) {
        return $L('早上好，(*)', nickname)
    }
    if (hour < 14) {
        return $L('中午好，(*)', nickname)
    }
    if (hour < 18) {
        return $L('下午好，(*)', nickname)
    }
    return $L('晚上好，(*)', nickname)
}

/** 个人视角副标题：有超期先提超期，再提今日到期 */
export function mySummary(counts: {overdue: number, today: number}): string {
    if (counts.overdue > 0) {
        return $L('有 (*) 项已超期，建议先处理', counts.overdue)
    }
    if (counts.today > 0) {
        return $L('有 (*) 项今日到期', counts.today)
    }
    return $L('今日无到期任务')
}

/** 超期最久的天数（按自然日） */
export function overdueMaxDays(list: Task[], now: Dayjs): number {
    const today = now.startOf('day')
    return list.reduce((max, task) => task.end_at ? Math.max(max, today.diff(dayjs(task.end_at).startOf('day'), 'day')) : max, 0)
}

/** 今日到期里最早的截止时刻（HH:mm），没有返回空串 */
export function todayNearest(list: Task[]): string {
    const ends = list.map(task => task.end_at).filter((end): end is string => !!end).sort()
    return ends.length > 0 ? dayjs(ends[0]).format('HH:mm') : ''
}

/** 今天到期的任务数 */
export function dueTodayCount(list: Task[], now: Dayjs): number {
    return list.filter(task => task.end_at && dayjs(task.end_at).isSame(now, 'day')).length
}

/**
 * 默认收起策略（行动优先）：进入页面时按当时的数量算一次快照
 * - 超期或今日到期有任务时，「待开始」默认收起
 */
export function collapseStrategy(counts: {overdue: number, today: number, upcoming: number}): GroupType[] {
    return counts.upcoming > 0 && (counts.overdue > 0 || counts.today > 0) ? ['upcoming'] : []
}

/** 任务的负责人（我协助的任务行显示负责人头像） */
export function ownerUserid(task: Task): number {
    return task.task_user?.find(user => user.owner === 1)?.userid ?? 0
}
