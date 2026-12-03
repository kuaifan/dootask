/**
 * 窗口是否激活（用户正看着这个窗口）
 * - 浏览器：页面可见
 * - Electron：窗口聚焦（主进程推送 browserWindowFocus / browserWindowBlur）
 * - App：页面在前台（壳调 __onPageResume / __onPagePause），App 应用窗口休眠时也算未激活
 */
import {ref, watch} from 'vue'
import {setAppCallback} from './app'
import {appWindowHibernated} from './app-window'
import {electronListen} from './electron'
import {isApp, isElectron} from './env'

export const windowActive = ref(isApp || (isElectron ? document.hasFocus() : document.visibilityState === 'visible'))

export function setupWindowActive(): void {
    if (isApp) {
        let resumed = true
        const update = () => {
            windowActive.value = resumed && !appWindowHibernated.value
        }
        setAppCallback('__onPagePause', () => {
            resumed = false
            update()
        })
        setAppCallback('__onPageResume', () => {
            resumed = true
            update()
        })
        watch(appWindowHibernated, update)
    } else if (isElectron) {
        electronListen('browserWindowBlur', () => {
            windowActive.value = false
        })
        electronListen('browserWindowFocus', () => {
            windowActive.value = true
        })
    } else {
        document.addEventListener('visibilitychange', () => {
            windowActive.value = document.visibilityState === 'visible'
        })
    }
}
