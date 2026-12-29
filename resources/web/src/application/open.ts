/**
 * 应用入口的全局打开与图标辅助：应用页、全局搜索共用，避免两处重复维护系统卡片分发逻辑
 */
import {goForward} from '@/app/navigation'
import {apiUrl} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import {showDrawer} from '@/shell/drawers'
import type {SystemCardValue} from './cards'

/** 系统卡片图标地址 */
export function systemCardIcon(icon: string): string {
    return apiUrl(`../images/application/${icon}.svg`)
}

/**
 * 打开可从任意页面直达的系统功能卡片；属于应用页局部弹窗 / 抽屉的卡片返回 false
 */
export function openGlobalSystemCard(value: SystemCardValue, options?: {reportFromBadge?: boolean}): boolean {
    switch (value) {
        case 'calendar':
        case 'file':
        case 'setting':
            goForward({name: `manage-${value}`})
            return true
        case 'report':
            runCommand('report.open', options?.reportFromBadge ? 'receive' : 'my')
            return true
        case 'favorite':
        case 'recent':
        case 'mybot':
        case 'meeting':
        case 'complaint':
            showDrawer(value)
            return true
        case 'allUser':
            showDrawer('team')
            return true
        case 'signin':
            showDrawer('checkin')
            return true
        case 'createGroup':
            runCommand('group.create')
            return true
        case 'addProject':
            runCommand('project.add')
            return true
        case 'addTask':
            runCommand('task.add')
            return true
        default:
            return false
    }
}
