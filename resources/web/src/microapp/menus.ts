/**
 * 应用窗口入口的纯规则：已安装应用的变化检测、入口整理与命名
 * - 应用列表来自应用商店的已安装接口 + 管理员自定义菜单（system/microapp_menu），字段见 docs/microapp-window/contract.md 第 1 节
 * - 每个应用可以有多个入口，按应用内唯一的 key 区分；展开后每个入口的 name 是 `应用ID:key`，打开、保活、缓存都按 name
 */

/** 入口位置：应用中心常用 / 应用中心管理员 / 桌面左侧主导航（入口不写位置时不进任何菜单，只能被打开） */
export type MicroAppLocation = 'application' | 'application/admin' | 'main/menu'

/** 打开方式（意图）：整页 / 桌面端浮动窗口（移动端一律整页） */
export type MicroAppPresentation = 'page' | 'window'

/** 浮动窗口的参数（contract 第 1.2 节） */
export interface MicroAppWindowOptions {
    width: number
    height: number
    /** 带遮罩：独占、盖在其他窗口上面 */
    mask: boolean
    /** 点遮罩关闭，只在 mask 时生效 */
    mask_closable: boolean
    /** false 时始终居中 */
    draggable: boolean
    resizable: boolean
}

/** 浮动窗口的默认参数：整页的应用切到窗口打开时也用它 */
export const DEFAULT_WINDOW: Readonly<MicroAppWindowOptions> = {width: 420, height: 640, mask: false, mask_closable: false, draggable: true, resizable: true}

/** 外观：主程序画标题栏 / 应用自己画顶栏，主程序只叠胶囊 */
export type MicroAppChrome = 'default' | 'immersive'

/** 加载时的底色：一个颜色，或按主题分别配置 */
export type MicroAppBackground = string | {light?: string, dark?: string}

/** 胶囊「···」里应用追加的菜单项 */
export interface MicroAppCapsuleMenu {
    label: string
    value: string
}

/** 胶囊位置：到应用页面顶边（不含安全距离）和右边的距离，缺的一边用主程序默认值 */
export interface MicroAppCapsulePosition {
    top?: number
    right?: number
}

/** 胶囊出现的场景：手机（竖屏网页、App）/ 桌面浮动窗口 / 桌面整页和独立窗口 */
export type MicroAppCapsuleScene = 'mobile' | 'window' | 'page'

/** 各场景的胶囊默认位置（menu_items 的 capsule.position） */
export type MicroAppCapsulePositions = Partial<Record<MicroAppCapsuleScene, MicroAppCapsulePosition>>

/** 应用声明的一个窗口入口（menu_items 的一项，应用商店已整理好默认值和多语言） */
export interface MicroAppMenuItem {
    key: string
    /** 不写时不进任何菜单，只能通过 openApp、消息里的应用链接、主程序内置入口打开，按临时页面处理（离开就关，不进「已打开的应用」和最近打开） */
    location?: MicroAppLocation
    label: string
    icon: string
    url: string
    presentation: MicroAppPresentation
    /** 只有 presentation 为 window 时有，已补齐默认值 */
    window?: MicroAppWindowOptions
    chrome: MicroAppChrome
    popout: boolean
    external: boolean
    background?: MicroAppBackground
    badge_clear_on_open: boolean
    capsule?: {more_menus?: MicroAppCapsuleMenu[], position?: MicroAppCapsulePositions}
}

export interface InstalledApp {
    id: string
    name?: string
    version?: string
    install_at?: string
    /** 应用商店规整后的业务分类 slug 列表 */
    categories?: string[]
    menu_items?: unknown[]
    /** 应用令牌能调用的主程序接口 */
    permissions?: string[]
    /** external 页面所在的域名 */
    origins?: string[]
    /** 管理员自定义的菜单：不签发应用令牌，页面里用不了 SDK */
    custom?: boolean
}

/** 展开后的入口：带所属应用 ID、唯一 name */
export interface MicroAppMenu extends MicroAppMenuItem {
    id: string
    name: string
    /** 应用所属业务分类 slug 列表（应用商店透传，自定义菜单为空） */
    categories: string[]
    /** 管理员自定义的菜单 */
    custom: boolean
    /** 应用登记的 external 页面域名（origin） */
    origins: string[]
}

export type MicroAppChangeType = 'uninstall' | 'update' | 'reinstall'

export interface MicroAppChange {
    type: MicroAppChangeType
    id: string
}

/** 「系统功能」应用只提供功能开关，不产生入口（否则和内置入口重复） */
const SYSTEM_FUNCTIONS_APP = 'system-functions'

const CAPSULE_SCENES: readonly MicroAppCapsuleScene[] = ['mobile', 'window', 'page']

const LOCATIONS: readonly MicroAppLocation[] = ['application', 'application/admin', 'main/menu']
const PRESENTATIONS: readonly MicroAppPresentation[] = ['page', 'window']

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): string {
    return typeof value === 'string' ? value.trim() : ''
}

function background(value: unknown): MicroAppBackground | undefined {
    if (typeof value === 'string') {
        return value.trim() || undefined
    }
    if (isRecord(value)) {
        const light = text(value.light)
        const dark = text(value.dark)
        return light || dark ? {...light ? {light} : {}, ...dark ? {dark} : {}} : undefined
    }
    return undefined
}

/** 应用登记的域名，只留合法的 origin */
function appOrigins(value: unknown): string[] {
    const list = Array.isArray(value) ? value : []
    return list.filter((item): item is string => typeof item === 'string' && URL.canParse(item)).map(item => new URL(item).origin)
}

function positive(value: unknown, fallback: number): number {
    return typeof value === 'number' && value > 0 ? Math.round(value) : fallback
}

/** 窗口参数补默认值 */
export function normalizeWindow(value: unknown): MicroAppWindowOptions {
    const raw = isRecord(value) ? value : {}
    const mask = raw.mask === true
    return {
        width: positive(raw.width, DEFAULT_WINDOW.width),
        height: positive(raw.height, DEFAULT_WINDOW.height),
        mask,
        mask_closable: mask && raw.mask_closable === true,
        draggable: raw.draggable !== false,
        resizable: raw.resizable !== false,
    }
}

function capsuleMenus(value: unknown): MicroAppCapsuleMenu[] {
    const list = isRecord(value) && Array.isArray(value.more_menus) ? value.more_menus : []
    return list.filter(isRecord).map(item => ({label: text(item.label), value: text(item.value)})).filter(item => item.label && item.value)
}

/** 胶囊位置：只留有限的数字，一边都没有时为 null；数值不限，超出页面时由主程序贴边 */
export function capsulePosition(value: unknown): MicroAppCapsulePosition | null {
    if (!isRecord(value)) {
        return null
    }
    const position: MicroAppCapsulePosition = {}
    for (const side of ['top', 'right'] as const) {
        const item = value[side]
        if (typeof item === 'number' && Number.isFinite(item)) {
            position[side] = Math.round(item)
        }
    }
    return Object.keys(position).length ? position : null
}

function capsulePositions(value: unknown): MicroAppCapsulePositions | null {
    const raw = isRecord(value) && isRecord(value.position) ? value.position : {}
    const positions: MicroAppCapsulePositions = {}
    for (const scene of CAPSULE_SCENES) {
        const position = capsulePosition(raw[scene])
        if (position) {
            positions[scene] = position
        }
    }
    return Object.keys(positions).length ? positions : null
}

/**
 * 整理一个入口：key、url 缺一项或位置写错的不要（不写位置的保留，只是不进菜单）；其余字段按 contract 的默认值补齐
 * （应用商店已经整理过，这里兜底管理员自定义菜单和旧缓存）
 */
export function normalizeMenuItem(raw: unknown): MicroAppMenuItem | null {
    if (!isRecord(raw)) {
        return null
    }
    const key = text(raw.key)
    const url = text(raw.url)
    const location = text(raw.location) as MicroAppLocation
    if (!key || !url || (location && !LOCATIONS.includes(location))) {
        return null
    }
    const presentation = PRESENTATIONS.includes(raw.presentation as MicroAppPresentation) ? raw.presentation as MicroAppPresentation : 'page'
    const more = capsuleMenus(raw.capsule)
    const position = capsulePositions(raw.capsule)
    return {
        key,
        ...location ? {location} : {},
        label: text(raw.label),
        icon: text(raw.icon),
        url,
        presentation,
        ...presentation === 'window' ? {window: normalizeWindow(raw.window)} : {},
        chrome: raw.chrome === 'immersive' ? 'immersive' : 'default',
        popout: raw.popout !== false,
        external: raw.external === true,
        background: background(raw.background),
        badge_clear_on_open: raw.badge_clear_on_open !== false,
        ...more.length || position ? {capsule: {...more.length ? {more_menus: more} : {}, ...position ? {position} : {}}} : {},
    }
}

/**
 * 新旧已安装列表的变化：卸载（新列表里没有）、更新（版本号变了）、重装（安装时间变了）
 */
export function diffApps(prev: readonly InstalledApp[], next: readonly InstalledApp[]): MicroAppChange[] {
    const changes: MicroAppChange[] = []
    for (const old of prev) {
        if (!next.some(app => app.id === old.id)) {
            changes.push({type: 'uninstall', id: old.id})
        }
    }
    for (const old of prev) {
        const app = next.find(item => item.id === old.id)
        if (!app) {
            continue
        }
        if (old.version !== app.version) {
            changes.push({type: 'update', id: old.id})
        } else if (old.install_at !== app.install_at) {
            changes.push({type: 'reinstall', id: old.id})
        }
    }
    return changes
}

/** 入口的唯一名称 */
export function menuName(id: string, key: string): string {
    return `${id}:${key}`
}

/**
 * 把每个应用的入口展开成独立的入口：同一应用里 key 重复的只留第一个；名称没写时用应用名称
 */
export function buildMenus(apps: readonly InstalledApp[]): MicroAppMenu[] {
    const menus: MicroAppMenu[] = []
    for (const app of apps) {
        if (app.id === SYSTEM_FUNCTIONS_APP) {
            continue
        }
        const origins = appOrigins(app.origins)
        for (const raw of app.menu_items ?? []) {
            const item = normalizeMenuItem(raw)
            const name = item ? menuName(app.id, item.key) : ''
            if (!item || menus.some(menu => menu.name === name)) {
                continue
            }
            const categories = Array.isArray(app.categories)
                ? app.categories.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean)
                : []
            menus.push({...item, label: item.label || app.name || app.id, id: app.id, name, categories, custom: app.custom === true, origins})
        }
    }
    return menus
}
