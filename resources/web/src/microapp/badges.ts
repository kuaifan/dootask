/**
 * 微应用菜单角标（插件 / 自定义微应用）：map[appid][menuKey] = {count, dot}，menuKey 为空串表示应用的第一个菜单
 * - 应用列表刷新后用 apps/badge/list 整体初始化，只保留有数字或红点的项
 * - WebSocket appBadge 增量更新单项
 * - 角标真值在插件那边，主程序只存储和分发；打开配置了 badge_clear_on_open 的菜单时本地清掉并告诉服务端
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {get, post} from '@/api/client'
import {onSocket} from '@/realtime/socket'

export interface AppBadge {
    count: number
    dot: boolean
}

export type AppBadgeMap = Record<string, Record<string, AppBadge>>

interface AppBadgePush {
    appid: string
    menu_key?: string
    count?: number | string
    dot?: boolean
}

declare module '@/realtime/socket' {
    interface SocketMessages {
        appBadge: {data?: AppBadgePush}
    }
}

const EMPTY: AppBadge = Object.freeze({count: 0, dot: false})

/** 整理服务端的角标快照：只留 count > 0 或有红点的项 */
export function normalizeBadgeMap(raw: unknown): AppBadgeMap {
    const map: AppBadgeMap = {}
    if (!raw || typeof raw !== 'object') {
        return map
    }
    for (const [appid, menus] of Object.entries(raw as Record<string, unknown>)) {
        if (!appid || !menus || typeof menus !== 'object') {
            continue
        }
        for (const [key, value] of Object.entries(menus as Record<string, Partial<AppBadge> | null>)) {
            const count = Number(value?.count) || 0
            const dot = !!value?.dot
            if (count > 0 || dot) {
                (map[appid] ??= {})[key] = {count, dot}
            }
        }
    }
    return map
}

export const useAppBadgeStore = defineStore('appBadges', () => {
    const map = ref<AppBadgeMap>({})

    const badges = computed(() => Object.values(map.value).flatMap(menus => Object.values(menus)))
    /** 所有应用角标数字之和 */
    const total = computed(() => badges.value.reduce((sum, badge) => sum + badge.count, 0))
    /** 是否有任一红点 */
    const anyDot = computed(() => badges.value.some(badge => badge.dot))

    function badge(appid: string, menuKey = ''): AppBadge {
        return map.value[appid]?.[menuKey] ?? EMPTY
    }

    function set({appid, menu_key: menuKey = '', count, dot}: AppBadgePush): void {
        if (!appid) {
            return
        }
        (map.value[appid] ??= {})[menuKey] = {count: Number(count) || 0, dot: !!dot}
    }

    function clearApp(appid: string): void {
        delete map.value[appid]
    }

    /** 打开菜单时清角标（菜单配置了 badge_clear_on_open） */
    function clearOnOpen(appid: string, menuKey = ''): void {
        delete map.value[appid]?.[menuKey]
        post('apps/badge/clear', {appid, menu_key: menuKey}).catch(error => console.warn('[appBadge]', error))
    }

    async function load(): Promise<void> {
        const {data} = await get('apps/badge/list')
        map.value = normalizeBadgeMap(data)
    }

    return {map, total, anyDot, badge, set, clearApp, clearOnOpen, load}
})

onSocket('appBadge', ({data}) => {
    if (data) {
        useAppBadgeStore().set(data)
    }
})
