/**
 * 管理员自定义应用菜单（system/microapp_menu）：接口数据 ↔ 编辑表单（纯函数）
 * - 每个应用只编辑第一个菜单；可见范围后端存数组，表单用 admin / all
 * - 表单没有的菜单字段（key、角标、胶囊菜单等）原样保留，保存时一并提交
 * - 字段含义见 docs/microapp-window/contract.md 第 1.4 节
 * - 保存时应用 ID、菜单 URL、菜单标题（可退回应用名称、应用 ID）缺一项就不能保存
 */
import {DEFAULT_WINDOW, normalizeWindow, type InstalledApp, type MicroAppChrome, type MicroAppLocation, type MicroAppMenuItem, type MicroAppPresentation, type MicroAppWindowOptions} from '@/microapp/menus'

export type CustomMenuVisible = 'admin' | 'all'

export interface CustomMenuDraft {
    /** 列表 key（不提交） */
    uid: string
    id: string
    name: string
    version: string
    /** 表单没有的菜单字段 */
    extra: Partial<MicroAppMenuItem>
    menu: {
        label: string
        url: string
        icon: string
        location: MicroAppLocation
        visible_to: CustomMenuVisible
        presentation: MicroAppPresentation
        /** 窗口参数，presentation 为 window 时才提交 */
        window: MicroAppWindowOptions
        chrome: MicroAppChrome
        external: boolean
        popout: boolean
        background_light: string
        background_dark: string
    }
}

export interface CustomMenuPayload {
    id: string
    name: string
    version: string
    visible_to: CustomMenuVisible
    menu_items: Record<string, unknown>[]
}

type CustomApp = InstalledApp & {name?: string, visible_to?: string[] | string}

let uidSeed = 0

function nextUid(): string {
    uidSeed += 1
    return `custom_${uidSeed}`
}

export function createCustomMenu(): CustomMenuDraft {
    return {
        uid: nextUid(),
        id: '',
        name: '',
        version: 'custom',
        extra: {},
        menu: {
            label: '',
            url: '',
            icon: '',
            location: 'application',
            visible_to: 'admin',
            presentation: 'page',
            window: {...DEFAULT_WINDOW},
            chrome: 'default',
            external: false,
            popout: true,
            background_light: '',
            background_dark: '',
        },
    }
}

const text = (value: unknown) => typeof value === 'string' ? value : ''

export function normalizeCustomMenus(list: unknown): CustomMenuDraft[] {
    if (!Array.isArray(list)) {
        return []
    }
    return (list as CustomApp[]).map(app => {
        const draft = createCustomMenu()
        const item = app.menu_items?.[0] as (Partial<MicroAppMenuItem> & {visible_to?: unknown}) | undefined
        const {label, url, icon, location, presentation, window, chrome, external, popout, background, ...extra} = item ?? {}
        delete extra.visible_to
        const visible = Array.isArray(app.visible_to) ? (app.visible_to.includes('all') ? 'all' : 'admin') : app.visible_to
        const colors = typeof background === 'string' ? {light: background} : background ?? {}
        return {
            ...draft,
            id: text(app.id),
            name: text(app.name),
            version: text(app.version) || draft.version,
            extra,
            menu: {
                label: text(label),
                url: text(url),
                icon: text(icon),
                location: location ?? draft.menu.location,
                visible_to: visible === 'all' ? 'all' : 'admin',
                presentation: presentation ?? draft.menu.presentation,
                window: normalizeWindow(window),
                chrome: chrome ?? draft.menu.chrome,
                external: external ?? draft.menu.external,
                popout: popout ?? draft.menu.popout,
                background_light: text(colors.light),
                background_dark: text(colors.dark),
            },
        }
    })
}

/** 复制一项：应用 ID、名称、菜单标题加 copy 后缀 */
export function duplicateCustomMenu(source: CustomMenuDraft): CustomMenuDraft {
    return {
        ...source,
        uid: nextUid(),
        extra: {...source.extra},
        id: source.id ? `${source.id}_copy` : '',
        name: source.name ? `${source.name} copy` : '',
        menu: {...source.menu, window: {...source.menu.window}, label: source.menu.label ? `${source.menu.label} copy` : ''},
    }
}

/** 转成提交格式；必填项缺失时返回 null */
export function formatCustomMenu(draft: CustomMenuDraft): CustomMenuPayload | null {
    const id = draft.id.trim()
    const url = draft.menu.url.trim()
    const label = (draft.menu.label || draft.name || draft.id).trim()
    if (!id || !url || !label) {
        return null
    }
    const {visible_to: visible, window, background_light: light, background_dark: dark, ...menu} = draft.menu
    const background = Object.fromEntries(Object.entries({light: light.trim(), dark: dark.trim()}).filter(([, value]) => value))
    return {
        id,
        name: draft.name.trim(),
        version: draft.version || 'custom',
        visible_to: visible,
        menu_items: [{
            ...draft.extra,
            ...menu,
            icon: menu.icon.trim(),
            url,
            label,
            ...menu.presentation === 'window' ? {window: normalizeWindow(window)} : {},
            ...Object.keys(background).length > 0 ? {background} : {},
        }],
    }
}
