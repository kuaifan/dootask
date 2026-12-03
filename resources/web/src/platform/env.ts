/**
 * 运行环境识别。业务代码不要直接判断平台，能力差异统一走 platform 下的模块
 */

/** 接口请求头 platform 的取值，后端据此区分设备 */
export type PlatformName = 'web' | 'mac' | 'win' | 'ios' | 'android'

export type Shell = 'browser' | 'electron' | 'app'

export interface Environment {
    shell: Shell
    platform: PlatformName
    /** Electron 主窗口 */
    isMainWindow: boolean
    /** Electron 子窗口（独立的会话、任务等窗口） */
    isSubWindow: boolean
}

export function detectEnvironment(userAgent: string, hasElectronBridge: boolean): Environment {
    if (hasElectronBridge) {
        return {
            shell: 'electron',
            platform: /macintosh|mac os x/i.test(userAgent) ? 'mac' : 'win',
            isMainWindow: /\sMainTaskWindow\//.test(userAgent),
            isSubWindow: /\sSubTaskWindow\//.test(userAgent),
        }
    }
    if (/(android|ios)_kuaifan_eeui/i.test(userAgent)) {
        return {
            shell: 'app',
            platform: /ios_kuaifan_eeui/i.test(userAgent) ? 'ios' : 'android',
            isMainWindow: false,
            isSubWindow: false,
        }
    }
    return {shell: 'browser', platform: 'web', isMainWindow: false, isSubWindow: false}
}

export const env: Readonly<Environment> = detectEnvironment(
    navigator.userAgent,
    // preload 通过 contextBridge 暴露 window.electron（类型见 ./electron）
    !!window.electron,
)

export const isElectron = env.shell === 'electron'
export const isApp = env.shell === 'app'
/** Electron 或 App 客户端 */
export const isClient = isElectron || isApp
/** 微信内置浏览器 */
export const isWechat = /MicroMessenger/i.test(navigator.userAgent)
/** 苹果电脑（含浏览器），快捷键用 ⌘ */
export const isMacOS = /macintosh|mac os x/i.test(navigator.userAgent)
/** 快捷键提示里的修饰键名 */
export const modKey = isMacOS ? '⌘' : 'Ctrl'
