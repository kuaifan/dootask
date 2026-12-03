/**
 * 应用窗口设置（Electron）：页面型应用默认在独立窗口打开，存 localStorage
 */
import {ref} from 'vue'

export interface AppWindowSettings {
    /** 页面型（page）、允许弹出的应用默认在独立窗口打开 */
    standalone: boolean
}

const STORAGE_KEY = '__microapp:windowConf__'

function read(): AppWindowSettings {
    try {
        const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<AppWindowSettings> | null
        return {standalone: value?.standalone === true}
    } catch {
        return {standalone: false}
    }
}

export const appWindowSettings = ref<AppWindowSettings>(read())

export function saveAppWindow(value: AppWindowSettings): void {
    appWindowSettings.value = {...value}
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appWindowSettings.value))
}
