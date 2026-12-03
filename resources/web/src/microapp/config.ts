/**
 * 打开应用窗口的纯规则：打开请求解析、地址与变量替换、底色、消息里的打开元素
 * - 所有入口（应用中心、主导航、消息里的 `.open-micro-app`、OKR、AI 助手、SDK openApp 等）传入 MicroAppOpenRequest，
 *   经 buildConfig 得到窗口使用的 MicroAppConfig
 * - 入口字段见 docs/microapp-window/contract.md 第 1.2 节
 */
import {DEFAULT_WINDOW, menuName, type MicroAppBackground, type MicroAppCapsuleMenu, type MicroAppCapsulePositions, type MicroAppChrome, type MicroAppMenu, type MicroAppPresentation, type MicroAppWindowOptions} from './menus'

export type MicroAppQuery = Record<string, string | number | boolean>

/** 打开请求：应用 ID、入口 key（不传时取这个应用的第一个入口）、拼到地址上的 query 参数 */
export interface MicroAppOpenRequest {
    id: string
    key?: string
    query?: MicroAppQuery
    /** 主程序入口 ⌘ / Ctrl + 点击：允许弹出的直接在独立窗口打开（应用的 openApp 不传） */
    newWindow?: boolean
}

/** 容器里的窗口类型：主程序内嵌（embed）/ 独立窗口（popout，/single/apps/:name） */
export type MicroAppWindowType = 'embed' | 'popout'

/** 窗口使用的完整配置 */
export interface MicroAppConfig {
    id: string
    key: string
    /** 唯一名称 `应用ID:key`，打开、保活、缓存都按它 */
    name: string
    title: string
    /** 完整地址 */
    url: string
    /** 打开请求里拼到地址上的 query 参数（整页应用的路由地址带上它，刷新后能按原样打开） */
    query: MicroAppQuery
    /** 地址的 origin，postMessage 只认它 */
    origin: string
    /** external 页面允许的 origin：入口地址的加上应用登记的（Electron / App 只给这些页面注入通道） */
    origins: string[]
    presentation: MicroAppPresentation
    /** 浮动窗口参数（整页入口为默认值，切到窗口打开时用） */
    window: MicroAppWindowOptions
    chrome: MicroAppChrome
    popout: boolean
    external: boolean
    background?: MicroAppBackground
    /** 胶囊「···」里应用的菜单（配置的，运行时可被 setCapsuleMenus 换掉） */
    capsuleMenus: MicroAppCapsuleMenu[]
    /** 各场景的胶囊默认位置（沉浸式才生效，运行时可被 setCapsulePosition 临时改掉） */
    capsulePosition: MicroAppCapsulePositions
    badge_clear_on_open: boolean
    /** 临时页面：入口不在任何菜单里（没写 location），离开就关，不进「已打开的应用」和最近打开 */
    transient: boolean
    /** 走 SDK 握手（管理员自定义菜单、调试页没有） */
    sdk: boolean
}

/** 地址里可替换的环境变量 */
export interface MicroAppVariables {
    theme: string
    language: string
    /** 应用商店里隐藏的应用（只给主程序自带的应用商店用） */
    storeHiddenAppIds: string[]
}

export interface BuildContext {
    /** 已安装的应用 ID */
    ids: readonly string[]
    menus: readonly MicroAppMenu[]
    /** 服务器站点根地址（以 / 结尾） */
    serverUrl: string
    variables: MicroAppVariables
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** 实际的应用 ID：完全相同，或按后缀匹配（支持传入短 ID）；未安装为 null */
export function resolveMicroAppId(ids: readonly string[], id: string): string | null {
    if (!id) {
        return null
    }
    if (ids.includes(id)) {
        return id
    }
    return ids.find(item => item.endsWith(id)) ?? null
}

/** 去掉开头的 /，`:端口` 换成服务器主机名加端口，替换 {system_base_url}，相对地址拼成服务器完整地址 */
export function resolveUrl(raw: string, serverUrl: string): string {
    const server = new URL(serverUrl)
    const url = raw
        .replace(/^\/+/, '')
        .replace(/^:(\d+)/, (_, port: string) => `${server.protocol}//${server.hostname}:${port}`)
        .replace(/\{system_base_url}/g, server.origin)
    if (/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(url)) {
        return url
    }
    return new URL(url, server).href
}

/** 替换环境变量 */
export function replaceVariables(url: string, variables: MicroAppVariables): string {
    return url
        .replace(/\{system_theme}/g, variables.theme)
        .replace(/\{system_lang}/g, variables.language)
        .replace(/\{store_hidden_app_ids}/g, encodeURIComponent(variables.storeHiddenAppIds.join(',')))
}

/** 把 query 参数拼到地址上（在 # 之前） */
export function appendQuery(url: string, query: MicroAppQuery | undefined): string {
    if (!query || Object.keys(query).length === 0) {
        return url
    }
    const target = new URL(url)
    Object.entries(query).forEach(([key, value]) => target.searchParams.set(key, String(value)))
    return target.href
}

function cleanQuery(value: unknown): MicroAppQuery | undefined {
    if (!isRecord(value)) {
        return undefined
    }
    const query: MicroAppQuery = {}
    Object.entries(value).forEach(([key, item]) => {
        if (key && (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean')) {
            query[key] = item
        }
    })
    return query
}

export type BuildResult
    = | {config: MicroAppConfig}
        | {error: 'invalid'}
        | {error: 'not_installed', id: string}
        | {error: 'no_entry', id: string, key: string}

/** 校验并组装配置：短 ID 解析成已安装的应用 ID；按 key 找入口（没传 key 取第一个），query 拼到地址上 */
export function buildConfig(request: unknown, context: BuildContext): BuildResult {
    if (!isRecord(request) || typeof request.id !== 'string' || !request.id) {
        return {error: 'invalid'}
    }
    const id = resolveMicroAppId(context.ids, request.id)
    if (!id) {
        return {error: 'not_installed', id: request.id}
    }
    const key = typeof request.key === 'string' ? request.key : ''
    const menu = key ? context.menus.find(item => item.name === menuName(id, key)) : context.menus.find(item => item.id === id)
    if (!menu) {
        return {error: 'no_entry', id, key}
    }
    // 先替换变量再拼地址：相对地址拼成完整地址时路径里的 { } 会被编码，变量就认不出来了
    const query = cleanQuery(request.query) ?? {}
    const url = appendQuery(resolveUrl(replaceVariables(menu.url, context.variables), context.serverUrl), query)
    return {
        config: {
            id,
            key: menu.key,
            name: menu.name,
            title: menu.label,
            url,
            query,
            origin: new URL(url).origin,
            origins: [...new Set([new URL(url).origin, ...menu.origins])],
            presentation: menu.presentation,
            window: menu.window ?? {...DEFAULT_WINDOW},
            chrome: menu.chrome,
            popout: menu.popout,
            external: menu.external,
            background: menu.background,
            capsuleMenus: menu.capsule?.more_menus ?? [],
            capsulePosition: menu.capsule?.position ?? {},
            badge_clear_on_open: menu.badge_clear_on_open,
            transient: !menu.location,
            sdk: !menu.custom,
        },
    }
}

/** 窗口底色：按主题取，深色缺失时用浅色；没配置为 transparent */
export function backgroundColor(background: MicroAppBackground | undefined, dark: boolean): string {
    if (!background) {
        return 'transparent'
    }
    if (typeof background === 'string') {
        return background
    }
    return (dark && background.dark) || background.light || background.dark || 'transparent'
}

/** 新窗口打开的配置缓存：同名覆盖，超过 50 条时删掉最早的 10 条 */
export function pushCachedApp(list: readonly MicroAppConfig[], config: MicroAppConfig): MicroAppConfig[] {
    const next = list.filter(item => item.name !== config.name)
    if (next.length > 50) {
        next.splice(0, 10)
    }
    next.push(config)
    return next
}

/**
 * 消息里 `.open-micro-app` 元素的打开请求：`data-app-id`、`data-app-key`，`data-app-query` 是 JSON 对象；
 * 没有应用 ID 时为 null
 */
export function microAppLinkConfig(dataset: DOMStringMap): MicroAppOpenRequest | null {
    const id = dataset.appId?.trim()
    if (!id) {
        return null
    }
    let query: MicroAppQuery | undefined
    try {
        query = dataset.appQuery ? cleanQuery(JSON.parse(dataset.appQuery)) : undefined
    } catch {
        query = undefined
    }
    return {id, ...dataset.appKey ? {key: dataset.appKey.trim()} : {}, ...query ? {query} : {}}
}

/** OKR 详情（消息里的 OKR 标签、OKR 会话） */
export function okrDetailsApp(id: number): MicroAppOpenRequest {
    return {id: 'okr', key: 'details', query: {id}}
}
