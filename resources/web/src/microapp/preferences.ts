/**
 * 桌面端按应用入口（name）记住的打开方式和窗口位置大小，存 localStorage
 * - 移动端一律整页，没有可记的
 * - 窗口位置大小只记可拖动的窗口（draggable: false 的始终居中，只记大小）
 */
import {ref} from 'vue'
import type {MicroAppConfig} from './config'
import type {MicroAppPresentation} from './menus'

export interface MicroAppWindowRect {
    x: number
    y: number
    width: number
    height: number
}

export interface MicroAppPreference {
    presentation?: MicroAppPresentation
    window?: MicroAppWindowRect
}

const STORAGE_KEY = '__microapp:preferences__'

function read(): Record<string, MicroAppPreference> {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
        return value && typeof value === 'object' ? value as Record<string, MicroAppPreference> : {}
    } catch {
        return {}
    }
}

export const appPreferences = ref<Record<string, MicroAppPreference>>(read())

function save(name: string, patch: MicroAppPreference): void {
    appPreferences.value = {...appPreferences.value, [name]: {...appPreferences.value[name], ...patch}}
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appPreferences.value))
}

export function savePresentation(name: string, value: MicroAppPresentation): void {
    save(name, {presentation: value})
}

export function saveWindowRect(name: string, rect: MicroAppWindowRect): void {
    save(name, {window: {x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height)}})
}

/** 记住的窗口位置大小 */
export function windowRect(name: string): MicroAppWindowRect | undefined {
    const rect = appPreferences.value[name]?.window
    return rect && [rect.x, rect.y, rect.width, rect.height].every(Number.isFinite) ? rect : undefined
}

/** 实际的打开方式：桌面端套用记住的，移动端一律整页 */
export function preferredPresentation(config: Pick<MicroAppConfig, 'name' | 'presentation'>, mobile: boolean): MicroAppPresentation {
    if (mobile) {
        return 'page'
    }
    const value = appPreferences.value[config.name]?.presentation
    return value === 'page' || value === 'window' ? value : config.presentation
}
