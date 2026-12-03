/**
 * 打开地址的三种方式，业务代码只用这里，不自己判断平台
 * - openWindow：内置窗口（Electron 标签页、App 子页面、浏览器新标签）
 * - openExternal：系统浏览器 / 系统应用
 * - downloadUrl：下载（Electron 交给下载管理器并打开下载窗口；App 用系统浏览器；浏览器新标签）
 * 窗口尺寸、独立窗口只对 Electron 有效
 */
import {electronRequest, electronSend} from '@/platform/electron'
import {appModule} from '@/platform/app'
import {isApp, isElectron} from '@/platform/env'
import {isLocalHost} from '@/platform/location'
import {apiUrl} from '@/platform/url'
import {openDownloadWindow} from '@/shell/download-window'
import {useUserStore} from '@/user/store'
import {userUrl} from './user-url'

function isServerUrl(url: string): boolean {
    try {
        return new URL(url).host === new URL(apiUrl('../')).host
    } catch {
        return false
    }
}

export interface OpenWindowOptions {
    /** Electron 窗口名：同名的窗口只开一个 */
    name?: string
    /** Electron：同名窗口已经开着时重新加载 */
    force?: boolean
    /** 固定标题（不跟随网页标题） */
    title?: string
    /** Electron：独立窗口（默认为标签页）及其尺寸；boundsKey 为记住位置和大小的分类（同类窗口共用，关窗口时记下，下次打开放回屏幕内）；hideTitleBar 隐藏系统标题栏（页面要用 useWindowTitleBar 让位） */
    window?: {width?: number, height?: number, minWidth?: number, minHeight?: number, boundsKey?: string, hideTitleBar?: boolean}
    /** Electron：外部应用的注入通道（hostUrl 为宿主页地址，只给 origins 里的页面注入，见 electron/lib/inject-host.js） */
    inject?: {hostUrl: string, origins: string[]}
    /** App：隐藏导航栏的完成按钮 */
    hiddenDone?: boolean
    /** App：子页面的状态（ready → create → start → resume → pause → stop → destroy，关掉时先 pause） */
    onStatus?: (status: string) => void
}

export function openWindow(url: string, {name, force, title, window: size, inject, hiddenDone, onStatus}: OpenWindowOptions = {}): void {
    if (isElectron) {
        const local = isServerUrl(url) || isLocalHost(url)
        electronSend('openWindow', {
            name,
            force,
            url: local ? userUrl(url) : url,
            title,
            titleFixed: !!title,
            ...size ? {mode: 'window', ...size} : {},
            ...inject ? {inject: {...inject, hostUrl: userUrl(inject.hostUrl)}} : {},
            // 外站不注入 preload（注入通道有自己的 preload）
            webPreferences: local || inject ? undefined : {contextIsolation: false},
        })
        return
    }
    if (isApp) {
        const href = userUrl(url)
        appModule('eeui')?.openPage({
            pageType: 'app',
            pageTitle: title || ' ',
            url: 'web.js',
            softInputMode: 'resize',
            params: {url: href, titleFixed: !!title, allowAccess: isLocalHost(href), showProgress: !isLocalHost(href), ...hiddenDone && {hiddenDone}},
        }, ({status}) => status && onStatus?.(status))
        return
    }
    window.open(url, '_blank')
}

export function openExternal(url: string): void {
    if (isElectron) {
        void electronRequest({action: 'openExternal', url}).catch(error => console.warn('[open]', error))
    } else if (isApp) {
        appModule('eeui')?.openWeb(url)
    } else {
        window.open(url, '_blank')
    }
}

/** withToken：地址上带当前用户 token（下载需要登录的文件） */
export function downloadUrl(url: string, withToken = true): void {
    const target = new URL(url, window.location.href)
    if (withToken) {
        target.searchParams.set('token', useUserStore().token)
    }
    if (isElectron) {
        openDownloadWindow()
        void electronRequest({action: 'createDownload', url: target.href}).catch(error => console.warn('[download]', error))
    } else if (isApp) {
        appModule('eeui')?.openWeb(target.href)
    } else {
        window.open(target.href, '_blank')
    }
}
