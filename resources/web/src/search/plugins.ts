/**
 * 跨应用联邦搜索源（HTTP Provider）前端同步与注册
 * - 启动 / 微应用列表刷新时请求 api/search/providers，将当前用户可见的插件搜索源动态注册到全局搜索 Provider 注册表
 * - 查询走主程序代理接口 api/search/plugin，支持 AbortSignal 取消、2 秒后端超时降级与点击通过 microapp.open 带 query 直达详情
 */
import {get} from '@/api/client'
import type {MicroAppQuery} from '@/microapp/config'
import {apiUrl} from '@/platform/url'
import {useUserStore} from '@/user/store'
import {registerSearchProvider, type PluginSearchType, type SearchItem, type SearchTag} from './sources'

export const RECENT_SEARCH_APP_LIMIT = 20

function recentStorageKey(): string | null {
    const userid = useUserStore().userId
    return userid > 0 ? `__search:recent_apps:${userid}__` : null
}

function readRecentSearchApps(key: string): string[] {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
        return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string' && id.trim() !== '') : []
    } catch {
        return []
    }
}

/** 最近在全局搜索里主动点选过的应用 ID（新的在前；不记录「搜索全部应用」批量展开） */
export function recentSearchAppIds(): string[] {
    const key = recentStorageKey()
    return key ? readRecentSearchApps(key) : []
}

/** 记录一次主动点选应用搜索（单点胶囊或「搜应用内」时调用，去重置顶） */
export function recordRecentSearchApp(appId: string): void {
    const clean = appId.trim()
    const key = recentStorageKey()
    if (!clean || !key) {
        return
    }
    const list = [clean, ...readRecentSearchApps(key).filter(item => item !== clean)].slice(0, RECENT_SEARCH_APP_LIMIT)
    try {
        localStorage.setItem(key, JSON.stringify(list))
    } catch {
        // 隐私模式或存储已满时静默忽略
    }
}

export interface PluginSearchProviderMeta {
    id: string
    app_id: string
    key: string
    name: string
    icon: string
    menu_key: string
    order: number
    in_app_search: boolean
}

export interface PluginSearchEntry {
    id: string
    title: string
    desc: string
    activity: string
    icon: string
    tags: SearchTag[]
    open?: {
        key?: string
        query?: MicroAppQuery
    }
}

export interface PluginSearchResponse {
    entries: PluginSearchEntry[]
    isPaginated: boolean
    cursor: string | number | null
}

let cleanups: (() => void)[] = []

function resolvePluginIcon(raw: string): string {
    const icon = raw.trim()
    if (!icon) {
        return ''
    }
    if (/^(https?:)?\/\//i.test(icon)) {
        return icon
    }
    return apiUrl(`../${icon.replace(/^\/+/, '')}`)
}

/** 清理已注册的动态插件搜索源 */
export function clearPluginSearchProviders(): void {
    cleanups.forEach(unregister => unregister())
    cleanups = []
}

/** 按后端返回的插件搜索源清单全量对账注册 */
export function syncPluginSearchProviders(list: readonly PluginSearchProviderMeta[]): void {
    clearPluginSearchProviders()
    for (const meta of list) {
        const providerType = (meta.id.startsWith('plugin:') ? meta.id : `plugin:${meta.app_id}:${meta.key}`) as PluginSearchType
        const fallbackIcon = resolvePluginIcon(meta.icon)
        const unregister = registerSearchProvider({
            type: providerType,
            name: meta.name,
            translated: true,
            mode: 'async',
            paginated: true,
            appId: meta.app_id,
            icon: fallbackIcon,
            onDemand: true,
            async search(key, take, signal): Promise<SearchItem[]> {
                const {data} = await get<PluginSearchResponse>(
                    'search/plugin',
                    {appid: meta.app_id, provider: meta.key, key, take},
                    {signal, spinner: false, checkNetwork: false},
                )
                const entries = Array.isArray(data?.entries) ? data.entries : []
                return entries.map(entry => ({
                    key,
                    type: providerType,
                    uid: entry.id,
                    id: 0,
                    title: entry.title,
                    desc: entry.desc ?? '',
                    activity: entry.activity ?? '',
                    icon: {kind: 'app', icon: resolvePluginIcon(entry.icon || '') || fallbackIcon},
                    tags: Array.isArray(entry.tags) ? entry.tags : [],
                    raw: {
                        appId: meta.app_id,
                        key: entry.open?.key || meta.menu_key || undefined,
                        query: entry.open?.query,
                    },
                }))
            },
        })
        cleanups.push(unregister)
    }
}

/** 拉取当前用户可见的插件搜索源清单并同步注册；失败静默忽略，不影响核心搜索 */
export async function refreshPluginSearchProviders(): Promise<void> {
    try {
        const {data} = await get<PluginSearchProviderMeta[]>(
            'search/providers',
            undefined,
            {spinner: false, checkNetwork: false},
        )
        syncPluginSearchProviders(Array.isArray(data) ? data : [])
    } catch (error) {
        console.warn('[pluginSearch]', error)
    }
}
