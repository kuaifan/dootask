/**
 * 仪表盘偏好（IndexedDB，键名沿用旧版）
 * - 视角：个人 / 部门总览；布局：列表 / 四象限；部门总览的重点关注条件
 * - 分组手动展开 / 收起只记当天，次日回到默认收起策略
 * - 「AI 今日」卡收起后当天不再出现
 */
import {reactive} from 'vue'
import {onCacheRead} from '@/app/cache'
import {idbGet, idbSet} from '@/storage/idb'
import {serverNow} from '@/system/server-time'
import type {GroupType} from './rules'
import {FOCUS_TYPES, type FocusType} from './team-rules'

export type DashboardView = 'my' | 'team'
export type DashboardLayout = 'list' | 'quad'
export type CollapseOverrides = Partial<Record<GroupType, 'open' | 'close'>>

declare module '@/storage/idb' {
    interface IdbSchema {
        dashboardView: DashboardView
        dashboardLayout: DashboardLayout
        dashboardTeamFocus: string
        dashboardCollapsed: {date: string, overrides: CollapseOverrides}
        dashboardAiTodayClosed: string
    }
}

export const dashboardPrefs = reactive({
    view: 'my' as DashboardView,
    layout: 'list' as DashboardLayout,
    focus: 'overdue' as FocusType,
    overrides: {} as CollapseOverrides,
    /** 「AI 今日」卡今天收起了 */
    aiTodayClosed: false,
})

const today = () => serverNow().format('YYYY-MM-DD')

export function setDashboardView(view: DashboardView): void {
    dashboardPrefs.view = view
    void idbSet('dashboardView', view)
}

export function setDashboardLayout(layout: DashboardLayout): void {
    dashboardPrefs.layout = layout
    void idbSet('dashboardLayout', layout)
}

export function setDashboardFocus(focus: FocusType): void {
    dashboardPrefs.focus = focus
    void idbSet('dashboardTeamFocus', focus)
}

export function setCollapseOverride(type: GroupType, value: 'open' | 'close'): void {
    // 先拿普通对象存库，响应式代理不能结构化克隆
    const overrides = {...dashboardPrefs.overrides, [type]: value}
    dashboardPrefs.overrides = overrides
    void idbSet('dashboardCollapsed', {date: today(), overrides})
}

export function closeAiToday(): void {
    dashboardPrefs.aiTodayClosed = true
    void idbSet('dashboardAiTodayClosed', today())
}

onCacheRead(async () => {
    const [view, layout, focus, collapsed, aiTodayClosed] = await Promise.all([
        idbGet('dashboardView'),
        idbGet('dashboardLayout'),
        idbGet('dashboardTeamFocus'),
        idbGet('dashboardCollapsed'),
        idbGet('dashboardAiTodayClosed'),
    ])
    dashboardPrefs.view = view === 'team' ? 'team' : 'my'
    dashboardPrefs.layout = layout === 'quad' ? 'quad' : 'list'
    dashboardPrefs.focus = FOCUS_TYPES.find(type => type === focus) ?? 'overdue'
    dashboardPrefs.aiTodayClosed = aiTodayClosed === today()
    dashboardPrefs.overrides = collapsed?.date === today() && collapsed.overrides && typeof collapsed.overrides === 'object' ? collapsed.overrides : {}
})
