/**
 * App 原生全屏编辑页（第二个 WebView）与原生之间的通信
 * - 页面 → 原生：ReactNativeWebView.postMessage(JSON)
 * - 原生 → 页面：调 window.editor 上的方法
 * 页面单独打包（见 vite.config.mts 的 editorPagePlugin），这里不能引用网页的 UI、store
 */

declare global {
    interface Window {
        ReactNativeWebView?: {postMessage: (data: string) => void}
        editor?: Record<string, (...args: never[]) => void>
    }
}

export function post(data: Record<string, unknown>): void {
    window.ReactNativeWebView?.postMessage(JSON.stringify(data))
}

/** 原生按主题传来的颜色，作为 CSS 变量（--名称）使用 */
export function applyTheme(colors: Record<string, string> | undefined): void {
    const style = document.documentElement.style
    for (const [name, value] of Object.entries(colors ?? {})) {
        style.setProperty(`--${name}`, value)
    }
}

/** 挂上页面样式，接口交给原生后通知页面就绪 */
export function boot(css: string, api: Record<string, (...args: never[]) => void>): void {
    const style = document.createElement('style')
    style.textContent = css
    document.head.append(style)
    window.editor = api
    post({type: 'boot'})
}
