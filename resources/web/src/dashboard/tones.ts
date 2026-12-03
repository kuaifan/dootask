/**
 * 分组配色（色条、标题、折叠箭头）
 */
import type {GroupType} from './rules'

export interface GroupTone {
    dot: string
    title: string
    chevron: string
}

export const GROUP_TONES: Record<GroupType, GroupTone> = {
    overdue: {dot: 'bg-danger', title: 'text-danger-text', chevron: 'text-dashboard-chevron-overdue'},
    today: {dot: 'bg-dashboard-blue', title: 'text-dashboard-blue-text', chevron: 'text-dashboard-chevron-today'},
    todo: {dot: 'bg-primary', title: 'text-primary', chevron: 'text-text-3'},
    upcoming: {dot: 'bg-dashboard-purple', title: 'text-dashboard-purple-text', chevron: 'text-dashboard-chevron-upcoming'},
    assist: {dot: 'bg-dashboard-grey', title: 'text-text-3', chevron: 'text-text-3'},
    completed: {dot: 'bg-success', title: 'text-success-text', chevron: 'text-dashboard-chevron-completed'},
}

/** 截止时间文字颜色 */
export const DEADLINE_TONES = {
    'overdue': 'font-semibold text-danger',
    'today': 'font-semibold text-warning-text',
    '': 'text-text-3',
} as const
