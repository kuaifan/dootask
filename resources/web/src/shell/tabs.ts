/**
 * 移动端底栏：五个 Tab、各自的地址、当前页属于哪个 Tab
 */
import type {RouteLocationNormalizedLoaded, RouteLocationRaw} from 'vue-router'

export type TabName = 'dashboard' | 'project' | 'dialog' | 'contacts' | 'application'

interface RouteLike {
    name?: RouteLocationNormalizedLoaded['name']
    params: RouteLocationNormalizedLoaded['params']
}

export const isProjectId = (value: unknown) => /^\d+$/.test(String(value ?? ''))

/** 显示底栏的页面：仪表盘、消息（含通讯录）、应用、项目列表（不含项目详情） */
export function isTabRoute(route: RouteLike): boolean {
    if (route.name === 'manage-project') {
        return !isProjectId(route.params['projectId'])
    }
    return ['manage-dashboard', 'manage-messenger', 'manage-application'].includes(String(route.name))
}

/** 当前页高亮哪个 Tab：日历、文件、设置从应用进入，算应用 */
export function activeTab(route: RouteLike): TabName | null {
    const name = String(route.name ?? '')
    if (['manage-calendar', 'manage-file', 'manage-application'].includes(name) || name.startsWith('manage-setting')) {
        return 'application'
    }
    if (name === 'manage-dashboard') {
        return 'dashboard'
    }
    if (name === 'manage-project' && !isProjectId(route.params['projectId'])) {
        return 'project'
    }
    if (name === 'manage-messenger') {
        return route.params['dialogAction'] === 'contacts' ? 'contacts' : 'dialog'
    }
    return null
}

export function tabLocation(tab: TabName): RouteLocationRaw {
    switch (tab) {
        case 'project':
            return {name: 'manage-project', params: {projectId: 'all'}}
        case 'dialog':
            return {name: 'manage-messenger', params: {dialogAction: 'dialog'}}
        case 'contacts':
            return {name: 'manage-messenger', params: {dialogAction: 'contacts'}}
        default:
            return {name: `manage-${tab}`}
    }
}
