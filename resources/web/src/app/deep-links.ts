/**
 * AI 回复里的页面深链（dootask://link/<id>）目录：id → 打开哪个页面
 * - 语义目录（供 AI 选择）在 resources/ai-kb/_meta/page-links.yaml，两边 id 必须一致（deep-links.test.ts 校验）
 * - 渲染时用 isDeepLinkId 校验（不在目录里的不渲染成链接），点击时用 deepLinkRoute 取路由
 */
import type {RouteLocationNamedRaw} from 'vue-router'

const LINKS = {
    // 顶层功能页
    dashboard: {name: 'manage-dashboard'},
    messenger: {name: 'manage-messenger'},
    calendar: {name: 'manage-calendar'},
    files: {name: 'manage-file'},
    application: {name: 'manage-application'},
    project_list: {name: 'manage-project', params: {projectId: 'all'}},

    // 设置
    setting_personal: {name: 'manage-setting-personal'},
    setting_checkin: {name: 'manage-setting-checkin'},
    setting_language: {name: 'manage-setting-language'},
    setting_theme: {name: 'manage-setting-theme'},
    setting_keyboard: {name: 'manage-setting-keyboard'},
    setting_license: {name: 'manage-setting-license'},
    setting_password: {name: 'manage-setting-password'},
    setting_email: {name: 'manage-setting-email'},
    setting_system: {name: 'manage-setting-system', query: {tab: 'general'}},
    setting_device: {name: 'manage-setting-device'},
    setting_version: {name: 'manage-setting-version'},
    setting_delete: {name: 'manage-setting-delete'},

    // 系统设置里的分栏
    setting_system_task_priority: {name: 'manage-setting-system', query: {tab: 'task'}},
    setting_system_column_template: {name: 'manage-setting-system', query: {tab: 'project'}},
    setting_system_file: {name: 'manage-setting-system', query: {tab: 'file'}},
} satisfies Record<string, RouteLocationNamedRaw>

export type DeepLinkId = keyof typeof LINKS

export function deepLinkIds(): DeepLinkId[] {
    return Object.keys(LINKS) as DeepLinkId[]
}

export function isDeepLinkId(id: string): id is DeepLinkId {
    return Object.hasOwn(LINKS, id)
}

/** 返回副本，调用方改动不影响目录 */
export function deepLinkRoute(id: DeepLinkId): RouteLocationNamedRaw {
    return structuredClone(LINKS[id]) as RouteLocationNamedRaw
}
