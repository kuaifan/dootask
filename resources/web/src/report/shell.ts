/**
 * 工作报告的入口：登记主框架抽屉、report.open 命令；主窗口接收独立窗口保存成功的广播
 * - report.open 不带标签时，有未读进「收到的汇报」，否则进「我的汇报」
 * - 查看、编辑在 Electron 里开独立窗口，其他平台在抽屉里再开一层（见 ReportDrawer）
 * - report.draft：草稿暂存后打开新增汇报，编辑页取出来填上
 */
import {onScopeDispose} from 'vue'
import {electronListen} from '@/platform/electron'
import {env, isElectron} from '@/platform/env'
import {useBadgeStore} from '@/shell/badges'
import {registerCommand} from '@/shell/commands'
import {registerDrawer, showDrawer} from '@/shell/drawers'
import {toast} from '@/ui/toast'
import {stashReportDraft} from './draft'
import ReportDrawer from './ReportDrawer.vue'
import './unread'
import {openReportEditWindow, REPORT_SAVED_CHANNEL, reportSavedCount} from './windows'

registerDrawer('report', ReportDrawer)

export function useReportShell(): void {
    const badges = useBadgeStore()
    onScopeDispose(registerCommand('report.open', tab => showDrawer('report', {tab: tab ?? (badges.report > 0 ? 'receive' : 'my')})))
    onScopeDispose(registerCommand('report.draft', draft => {
        stashReportDraft(draft)
        if (isElectron) {
            openReportEditWindow(0)
        } else {
            showDrawer('report', {tab: 'my', draft: Date.now()})
        }
    }))
    if (env.isMainWindow) {
        onScopeDispose(electronListen<{msg: string}>(REPORT_SAVED_CHANNEL, ({msg}) => {
            toast.success(msg)
            reportSavedCount.value++
        }))
    }
}
