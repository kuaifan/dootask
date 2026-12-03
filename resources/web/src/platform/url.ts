/**
 * 地址拼接
 * - systemInfo.origin：站点静态资源根地址。网页是站点根地址，Electron / App 内置资源是 './'（相对 index.html）
 * - systemInfo.apiUrl：接口根地址（以 /api/ 结尾）。网页为 null，用当前站点；客户端是用户设置的服务器
 * 已是绝对地址（含协议、// 或 / 开头）的原样返回
 */

const ABSOLUTE_RE = /^([a-z][a-z0-9+.-]*:|\/)/i

// 客户端未设置服务器时 apiUrl 的占位域名
const PLACEHOLDER_HOST = 'public'

export function originUrl(path: string): string {
    if (ABSOLUTE_RE.test(path)) {
        return path
    }
    return new URL(path, new URL(window.systemInfo.origin, window.location.href)).href
}

function apiBase(): URL {
    return new URL(window.systemInfo.apiUrl ?? '/api/', window.location.href)
}

/**
 * 接口地址，如 apiUrl('users/info')；'../xxx' 指向服务器站点根下的地址
 */
export function apiUrl(path: string): string {
    if (ABSOLUTE_RE.test(path)) {
        return path
    }
    return new URL(path, apiBase()).href
}

/**
 * 是否已有可用的服务器（客户端首次启动时还没设置）
 */
export function hasServer(): boolean {
    return apiBase().hostname !== PLACEHOLDER_HOST
}

/**
 * 官方或内网服务器（App 里显示《隐私政策》、删除帐号）
 */
export function isOfficialServer(): boolean {
    const host = apiBase().hostname
    return /dootask\.com$/.test(host)
        || /hitosea\.com$/.test(host)
        || /^127\.0\.0\.1/.test(host)
        || /^10\./.test(host)
        || /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(host)
        || /^192\.168\./.test(host)
}
