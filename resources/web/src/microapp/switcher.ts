/**
 * 胶囊「···」顶部的应用条：正在运行的在前（最近打开过的排前面），再用最近打开的补齐，不含当前应用，最多 SWITCHER_LIMIT 个
 * - 最近打开按用户记在 localStorage（新的在前），只认现在还在菜单里、有入口位置的应用（重新打开时不带 query）
 * - 独立窗口、App 应用窗口里不显示（独立窗口里切不了别的应用）；App 的胶囊由原生画，列表经 microApp.switcher 向主页面要（shared-webview/microapp.ts）
 */
import {ref} from 'vue'
import {useUserStore} from '@/user/store'
import type {MicroAppMenu} from './menus'
import {AI_APP_ID, useMicroAppStore} from './store'

export const SWITCHER_LIMIT = 20

export interface SwitcherApp {
    name: string
    id: string
    key: string
    title: string
    icon: string
    running: boolean
}

/** 正在运行的应用（取自窗口实例） */
export interface RunningApp {
    name: string
    id: string
    key: string
    title: string
    lastOpenAt: number
}

// 写入后递增，让读最近列表的计算属性重新取
const version = ref(0)

function storageKey(): string | null {
    const userid = useUserStore().userId
    return userid > 0 ? `__microapp:recent:${userid}__` : null
}

function read(key: string): string[] {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
        return Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : []
    } catch {
        return []
    }
}

/** 最近打开的应用入口（name），新的在前 */
export function recentAppNames(): string[] {
    void version.value
    const key = storageKey()
    return key ? read(key) : []
}

export function recordRecentApp(name: string): void {
    const key = storageKey()
    if (!key) {
        return
    }
    const list = [name, ...read(key).filter(item => item !== name)].slice(0, SWITCHER_LIMIT)
    localStorage.setItem(key, JSON.stringify(list))
    version.value++
}

/** 合成应用条：menus 传当前用户能看到的全部入口（取图标；最近打开的只认有入口位置的） */
export function mergeSwitcherApps(running: RunningApp[], recent: string[], menus: MicroAppMenu[], current: string): SwitcherApp[] {
    const byName = new Map(menus.map(menu => [menu.name, menu]))
    const list: SwitcherApp[] = [...running]
        .filter(app => app.name !== current)
        .sort((a, b) => b.lastOpenAt - a.lastOpenAt)
        .map(app => ({name: app.name, id: app.id, key: app.key, title: app.title, icon: byName.get(app.name)?.icon ?? '', running: true}))
    const seen = new Set([current, ...list.map(app => app.name)])
    for (const name of recent) {
        const menu = byName.get(name)
        if (menu?.location && !seen.has(name)) {
            seen.add(name)
            list.push({name, id: menu.id, key: menu.key, title: menu.label, icon: menu.icon, running: false})
        }
    }
    return list.slice(0, SWITCHER_LIMIT)
}

/** 当前用户的应用条：AI 助手关着时不列 */
export function switcherApps(running: RunningApp[], current: string): SwitcherApp[] {
    const store = useMicroAppStore()
    return mergeSwitcherApps(running, recentAppNames(), store.menus.filter(menu => menu.id !== AI_APP_ID || store.aiVisible), current)
}
