/**
 * 部门总览的纯规则：接口数据结构、页头摘要、部门范围文案、成员 / 优先级分布换算、重点关注条件
 */
import {$L} from '@/i18n'

/** 3 天内到期（与后端 DashboardTeam::SOON_DAYS 一致） */
export const SOON_DAYS = 3

export type FocusType = 'overdue' | 'soon' | 'hi' | 'noowner'
export const FOCUS_TYPES: readonly FocusType[] = ['overdue', 'soon', 'hi', 'noowner']

export interface TeamBlocks {
    uncompleted: number
    overdue: number
    overdue_owner_count: number
    due_soon: number
    week_completed: number
    last_week_completed: number
    no_owner: number
}

export interface TeamPriority {
    /** -1 表示未设置 */
    level: number
    name: string
    color: string
    num: number
}

export interface TeamMember {
    userid: number
    nickname: string
    total: number
    overdue: number
    segments: {start: number, progress: number, test: number}
}

export interface TeamStats {
    generated_at?: string
    member_count: number
    blocks: Partial<TeamBlocks>
    priority: TeamPriority[]
    members: TeamMember[]
}

export interface TeamOwner {
    userid: number
    nickname: string
}

export interface TeamTask {
    id: number
    parent_id: number
    project_id: number
    name: string
    end_at: string | null
    p_level: number
    p_name: string | null
    p_color: string | null
    flow_item_name: string | null
    flow_item_status: string | null
    flow_item_color: string | null
    project_name: string | null
    owners: TeamOwner[]
    owner: TeamOwner | null
}

/** 附加筛选：未完成 / 成员 / 优先级（优先于条件胶囊） */
export interface TeamFilter {
    kind: 'type' | 'member' | 'level'
    value: string | number
    label: string
}

export function emptyStats(): TeamStats {
    return {member_count: 0, blocks: {}, priority: [], members: []}
}

/** 页头摘要：超期优先，其次本周完成，都没有时不显示 */
export function teamSummary(blocks: Partial<TeamBlocks>): string {
    const {overdue = 0, overdue_owner_count: owners = 0, week_completed: week = 0} = blocks
    if (overdue > 0) {
        return owners > 0 ? $L('团队有 (*) 项已超期，涉及 (*) 人', overdue, owners) : $L('团队有 (*) 项已超期', overdue)
    }
    return week > 0 ? $L('团队本周已完成 (*) 项', week) : ''
}

/** 本周完成卡片的悬停提示 */
export function weekDiffText(blocks: Partial<TeamBlocks>): string {
    const {week_completed: week = 0, last_week_completed: last = 0} = blocks
    if (!week && !last) {
        return ''
    }
    const diff = week - last
    if (diff === 0) {
        return $L('与上周持平')
    }
    return `${$L('较上周')} ${diff > 0 ? '+' : ''}${diff}`
}

interface Department {
    id: number
    name: string
}

/**
 * 部门范围文案
 * - label（切换器）：全选时一个部门显示部门名、多个显示「部门总览」；只选一个显示部门名；多选「首个 +N」
 * - menuLabel（竖屏菜单）：全选多个部门时为「全部部门」，其余同 label
 */
export function scopeLabels(departments: readonly Department[], ids: readonly number[]): {label: string, menuLabel: string} {
    const picked = departments.filter(item => ids.includes(item.id))
    const selected = picked.length > 0 ? picked : departments
    const all = selected.length === departments.length
    let label: string
    if (all) {
        label = departments.length === 1 ? departments[0].name : $L('部门总览')
    } else if (selected.length === 1) {
        label = selected[0].name
    } else {
        label = `${selected[0].name} +${selected.length - 1}`
    }
    return {label, menuLabel: all && departments.length > 1 ? $L('全部部门') : label}
}

/** 成员横条长度：按占最多那人的比例，最短 4% */
export function memberBarWidth(total: number, max: number): string {
    return `${Math.max(Math.round(total / Math.max(max, 1) * 100), 4)}%`
}

/** 保留一位小数的百分比 */
export function percent1(count: number, total: number): number {
    return total > 0 ? Math.round(count / total * 1000) / 10 : 0
}

export type StageType = keyof TeamMember['segments']
export const STAGES: readonly StageType[] = ['start', 'progress', 'test']

export function stageLabel(type: StageType): string {
    switch (type) {
        case 'start':
            return $L('待处理')
        case 'progress':
            return $L('进行中')
        default:
            return $L('验收/测试')
    }
}

export interface PriorityItem extends TeamPriority {
    percent: number
}

/** 只留数量大于 0 的优先级，名称为空时显示「未设置」，百分比按未完成总数取整 */
export function priorityItems(priority: readonly TeamPriority[], uncompleted: number): PriorityItem[] {
    const total = Math.max(uncompleted, 1)
    return priority.filter(item => item.num > 0).map(item => ({
        ...item,
        name: item.name || $L('未设置'),
        percent: Math.round(item.num / total * 100),
    }))
}

/** 高优先级胶囊：系统优先级前 2 档（与后端口径一致） */
export function highPriority(priority: readonly TeamPriority[]): {label: string, num: number} {
    const tops = priority.filter(item => item.level > 0).slice(0, 2)
    return {
        label: tops.map(item => item.name).join(' / ') || $L('高优先级'),
        num: tops.reduce((sum, item) => sum + item.num, 0),
    }
}

export function focusEmptyTitle(focus: FocusType, filtered: boolean): string {
    if (filtered) {
        return $L('当前筛选条件下暂无任务')
    }
    switch (focus) {
        case 'overdue':
            return $L('暂无已超期任务')
        case 'soon':
            return $L('未来 (*) 天内暂无到期任务', SOON_DAYS)
        case 'hi':
            return $L('暂无高优先级任务')
        default:
            return $L('所有任务均已分配负责人')
    }
}
