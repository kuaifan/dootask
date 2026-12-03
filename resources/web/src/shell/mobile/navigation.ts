import type {RouteLocationRaw, Router} from 'vue-router'
import {isShellActive, shellGoBack} from '@/shared-webview/shell'

/**
 * 返回上一页；没有上一页（刷新后从链接直接打开）时替换成 fallback
 * App 共享 WebView 里按层内历史后退（浏览器历史里可能是别的层的页面）
 */
export function stackBack(router: Router, fallback: RouteLocationRaw): void {
    if (shellGoBack()) {
        return
    }
    if (!isShellActive() && window.history.state?.back) {
        router.back()
    } else {
        void router.replace(fallback)
    }
}
