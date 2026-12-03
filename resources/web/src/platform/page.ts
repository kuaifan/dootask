/**
 * 当前页面在多窗口 / 多 WebView 里的角色，以及刷新页面
 */
import {appModule, isAppFirstPage} from './app'
import {env, isApp} from './env'

/**
 * 是否从属页面：Electron 子窗口、App 原生子页面里另开的 WebView
 * 从属页面共用主页面的本地数据，只读不写（如登录用户）
 */
export function isSecondaryPage(): boolean {
    return env.isSubWindow || (isApp && !isAppFirstPage())
}

/**
 * 刷新页面；安卓 App 里 location.reload 可能读到旧缓存，改为让 WebView 带时间戳参数重新加载
 */
export function reloadPage(): void {
    const webview = env.platform === 'android' ? appModule('webview') : null
    if (!webview) {
        window.location.reload()
        return
    }
    const url = new URL(window.location.href)
    url.searchParams.set('_', String(Date.now()))
    webview.setUrl(url.href)
}
