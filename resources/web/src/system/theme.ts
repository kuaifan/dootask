/**
 * 主题：浅色 / 深色 / 跟随系统
 * - 设置存 localStorage（与旧版同一个键），换算出的深浅写到 <html data-theme>，样式全靠它切换
 * - Electron：多窗口同步，并存到主进程（窗口底色用）；App：通知原生更新状态栏和窗口底色
 * - 系统深浅：App 里问原生（WebView 的媒体查询不一定跟系统走），其他用媒体查询
 */
import {computed, ref, watch} from 'vue'
import {$L} from '@/i18n'
import {appModule, appSend} from '@/platform/app'
import {electronBroadcast, electronListen, electronSend} from '@/platform/electron'

export type ThemeMode = 'light' | 'dark' | 'auto'
export type ThemeName = 'light' | 'dark'

const STORAGE_KEY = '__system:themeConf__'
const SYNC_CHANNEL = 'syncTheme'

/** 菜单里的顺序 */
export const themeModes: readonly ThemeMode[] = ['auto', 'light', 'dark']

/** short：窄屏的短名称（「跟随系统」只叫「系统」） */
export function themeLabel(mode: ThemeMode, short = false): string {
    switch (mode) {
        case 'auto':
            return short ? $L('[theme].系统') : $L('跟随系统')
        case 'light':
            return $L('明亮')
        case 'dark':
            return $L('暗黑')
    }
}

function isThemeMode(value: unknown): value is ThemeMode {
    return themeModes.includes(value as ThemeMode)
}

function readMode(): ThemeMode {
    const saved = localStorage.getItem(STORAGE_KEY)
    return isThemeMode(saved) ? saved : 'auto'
}

/** 当前设置 */
export const themeMode = ref<ThemeMode>(readMode())

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

function readSystemDark(): boolean {
    const eeui = appModule('eeui')
    return eeui ? eeui.getThemeName() === 'dark' : darkQuery.matches
}

const systemDark = ref(readSystemDark())
darkQuery.addEventListener('change', event => {
    systemDark.value = appModule('eeui') ? readSystemDark() : event.matches
})

// Electron 主进程在系统主题变化时主动通知（媒体查询在部分系统上不会触发 change）
electronListen<{theme: ThemeName}>('systemThemeChanged', ({theme}) => {
    systemDark.value = theme === 'dark'
})

/**
 * 重新读取系统深浅（窗口回到前台时调用：App 在后台时系统切换了深浅不会收到 change）
 */
export function refreshSystemTheme(): void {
    systemDark.value = readSystemDark()
}

/** 实际生效的深浅 */
export const themeName = computed<ThemeName>(() => {
    if (themeMode.value === 'auto') {
        return systemDark.value ? 'dark' : 'light'
    }
    return themeMode.value
})

watch(themeName, name => {
    document.documentElement.dataset['theme'] = name
    // App 原生的窗口底色跟网页背景一致（没取到时壳用自带的默认色）
    const background = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim()
    appSend('updateTheme', {themeName: name, ...background && {themeDefault: {theme: {[name]: background}}}})
}, {immediate: true})

/**
 * 切换主题
 */
export function setThemeMode(mode: ThemeMode, broadcast = true): void {
    themeMode.value = mode
    localStorage.setItem(STORAGE_KEY, mode)
    electronSend('setStore', {key: 'themeConf', value: mode})
    if (broadcast) {
        electronBroadcast(SYNC_CHANNEL, {mode})
    }
}

electronListen<{mode: unknown}>(SYNC_CHANNEL, ({mode}) => {
    if (isThemeMode(mode)) {
        setThemeMode(mode, false)
    }
})
