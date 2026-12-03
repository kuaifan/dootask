/**
 * 给要打开的地址补上当前用户参数（打开本服务器的页面时免登录、保持语言和主题一致）
 * - 都补 language、theme、userid；本服务器或本地地址再补 token
 * - 客户端内置资源环境下，服务器的 /single/*、/meeting/* 页面改成本地 hash 路由打开
 * - userUrlRoute 反过来取这类地址对应的站内路由（App 二级网页页面打开 AI 助手时按它判断所在页面）
 */
import {languageName} from '@/i18n'
import {isLocalHost} from '@/platform/location'
import {apiUrl} from '@/platform/url'
import {themeMode} from '@/system/theme'
import {useUserStore} from '@/user/store'

export function userUrl(href: string): string {
    let url: URL
    try {
        url = new URL(href, window.location.href)
    } catch {
        return href
    }
    const isServer = url.host === new URL(apiUrl('../')).host
    if (isServer && isLocalHost(window.location.href) && /^\/(single|meeting)\//.test(url.pathname)) {
        const local = new URL(window.location.href)
        local.hash = url.pathname + url.search
        url = local
    }
    const user = useUserStore()
    url.searchParams.set('language', languageName)
    url.searchParams.set('theme', themeMode.value)
    url.searchParams.set('userid', String(user.userId))
    if (isServer || isLocalHost(url)) {
        url.searchParams.set('token', user.token)
    }
    return url.href
}

/** 地址对应的站内路由：本地 hash 路由（内置资源）取 hash，本服务器的页面取路径；外站或解析不了为 null */
export function userUrlRoute(href: string): string | null {
    let url: URL
    try {
        url = new URL(href)
    } catch {
        return null
    }
    if (url.origin === window.location.origin && isLocalHost(window.location.href)) {
        return url.hash.slice(1)
    }
    if (url.host === new URL(apiUrl('../')).host) {
        return url.pathname + url.search
    }
    return null
}
