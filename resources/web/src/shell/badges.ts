/**
 * 导航角标的数据：各领域（仪表盘任务、会话、汇报）拉到数据后写进来，侧边栏和底栏只管显示
 * - Electron：dock / 任务栏角标 = 未读消息 + 逾期任务
 * - App：窗口不在前台时把同一个数字发给原生做桌面角标
 */
import {defineStore} from 'pinia'
import {computed, reactive, ref, watch} from 'vue'
import {windowActive} from '@/platform/window-active'
import {messageBadgeText} from '@/dialog/badge'
import {useAppBadgeStore} from '@/microapp/badges'
import {appSend} from '@/platform/app'
import {electronSend} from '@/platform/electron'
import {useFunctionsStore} from '@/system/functions'
import {useUserStore} from '@/user/store'

export const useBadgeStore = defineStore('shellBadges', () => {
    /** 仪表盘：逾期、今日到期、待办的任务数 */
    const dashboard = reactive({overdue: 0, today: 0, todo: 0})
    /** 消息：未读（不含免打扰）、@、待办数；total 是各会话导航数之和（免打扰会话只算 @，客户端角标用） */
    const messages = reactive({unread: 0, mention: 0, todo: 0, total: 0})
    /** 未读的工作报告数（用户菜单「工作报告」） */
    const report = ref(0)
    /** 应用入口的聚合角标：汇报未读（汇报功能开启时）+ 所有微应用角标数之和；数字为 0 但有红点时显示红点 */
    const application = computed(() => {
        const appBadges = useAppBadgeStore()
        const reportCount = useFunctionsStore().enabled('report') ? report.value : 0
        return {count: reportCount + appBadges.total, dot: appBadges.anyDot}
    })

    const messageText = computed(() => messageBadgeText(messages))

    /** 仪表盘角标：逾期 → 今日 → 待办，只显示一个 */
    const dashboardBadge = computed(() => {
        if (dashboard.overdue > 0) {
            return {type: 'danger' as const, count: dashboard.overdue}
        }
        if (dashboard.today > 0) {
            return {type: 'info' as const, count: dashboard.today}
        }
        if (dashboard.todo > 0) {
            return {type: 'primary' as const, count: dashboard.todo}
        }
        return null
    })

    const unreadAndOverdue = computed(() => useUserStore().userId > 0 ? messages.total + dashboard.overdue : 0)

    return {dashboard, messages, application, report, messageText, dashboardBadge, unreadAndOverdue}
})

/** 主框架挂载后调用：把角标同步给客户端 */
export function syncClientBadge(): void {
    const badges = useBadgeStore()
    watch(() => badges.unreadAndOverdue, count => electronSend('setDockBadge', count), {immediate: true})
    watch([() => badges.unreadAndOverdue, windowActive], ([count, active]) => {
        if (!active) {
            appSend('setBdageNotify', {bdage: count})
        }
    })
}
