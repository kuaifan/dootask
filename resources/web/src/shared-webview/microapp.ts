/**
 * App 应用页胶囊「···」的壳桥接（见 bridge.md「微应用胶囊」microApp.*）：胶囊由原生画，应用条与收藏规则均对齐网页端
 * - microApp.switcher：原生传当前应用和它那边正在运行的应用，这里补上最近打开的、图标（microapp/switcher.ts）
 * - microApp.open：打开最近打开的应用（正在运行的原生自己切回，不经这里）
 * - microApp.favorited：查询当前应用是否支持收藏及收藏状态（口径对齐 microapp/app-menu.ts，仅应用中心「常用」区入口支持）
 * - microApp.favorite：切换收藏并通过 useAppSortStore().save() 实时同步应用中心 Pinia store 与服务端；失败原样抛出交给原生 showErrorToast
 */
import {microCardKey, toggleFavoriteKey} from '@/application/cards'
import {useAppSortStore} from '@/application/sorts'
import {openMicroApp} from '@/microapp/host'
import {useMicroAppStore} from '@/microapp/store'
import {switcherApps, type RunningApp} from '@/microapp/switcher'

interface NativeRunningApp {
    name?: unknown
    title?: unknown
    lastOpenAt?: unknown
}

export interface NativeMicroAppFavorite {
    supported: boolean
    favorited: boolean
}

function runningApp(item: NativeRunningApp): RunningApp {
    const name = String(item.name ?? '')
    const split = name.indexOf(':')
    return {
        name,
        id: split > 0 ? name.slice(0, split) : name,
        key: split > 0 ? name.slice(split + 1) : '',
        title: String(item.title ?? ''),
        lastOpenAt: Number(item.lastOpenAt) || 0,
    }
}

/** 仅允许在应用中心「常用」区出现的微应用入口支持收藏，口径与 microapp/app-menu.ts 的 favoriteKeyOf 完全一致 */
function favoriteKeyOf(name: string): string | null {
    if (!name) {
        return null
    }
    const menu = useMicroAppStore().applicationMenus.find(item => item.name === name)
    return menu ? microCardKey(menu) : null
}

async function loadFavoriteState(name: string): Promise<NativeMicroAppFavorite> {
    const key = favoriteKeyOf(name)
    if (!key) {
        return {supported: false, favorited: false}
    }
    const sorts = useAppSortStore()
    if (!sorts.loaded) {
        await sorts.load()
    }
    return {supported: true, favorited: sorts.isFavorite(key)}
}

async function toggleMicroAppFavorite(name: string): Promise<NativeMicroAppFavorite> {
    const key = favoriteKeyOf(name)
    if (!key) {
        return {supported: false, favorited: false}
    }
    const sorts = useAppSortStore()
    if (!sorts.loaded) {
        await sorts.load()
    }
    const {next: favorites, favorited} = toggleFavoriteKey(sorts.sorts.favorites, key)
    await sorts.save({...sorts.sorts, favorites})
    return {supported: true, favorited}
}

export function microAppHandlers() {
    return {
        'microApp.switcher': ({current, running}: {current?: unknown, running?: unknown}) => switcherApps(
            Array.isArray(running) ? running.map(item => runningApp(item as NativeRunningApp)).filter(app => app.name) : [],
            String(current ?? ''),
        ),
        'microApp.open': ({id, key}: {id?: unknown, key?: unknown}) => {
            void openMicroApp({id: String(id ?? ''), key: String(key ?? '')})
            return true
        },
        'microApp.favorited': ({name}: {name?: unknown}) => loadFavoriteState(String(name ?? '')),
        'microApp.favorite': ({name}: {name?: unknown}) => toggleMicroAppFavorite(String(name ?? '')),
    }
}
