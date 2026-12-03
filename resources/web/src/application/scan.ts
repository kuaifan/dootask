/**
 * 扫一扫（App）：调起原生扫码，按内容分三种
 * - 本服务器的登录二维码（http(s)://域名/login?qrcode=xxx）→ 弹扫码登录确认；域名和当前服务器不一致时警告
 * - 其他网址 → App 子页面打开
 * - 其他文本 → 弹窗显示扫描结果
 */
import {apiUrl} from '@/platform/url'
import {appModule} from '@/platform/app'

export type ScanResult
    = | {kind: 'login', code: string}
        | {kind: 'login-mismatch', host: string, current: string}
        | {kind: 'url', url: string}
        | {kind: 'text', text: string}

/** 当前服务器域名（含端口，小写） */
export function currentHost(): string {
    return new URL(apiUrl('../')).host.toLowerCase()
}

export function parseScan(text: string, current: string): ScanResult {
    const login = text.match(/^https?:\/\/([^/]+)\/login\?qrcode=(.+)$/i)
    if (login) {
        const host = login[1]!.toLowerCase()
        return host === current ? {kind: 'login', code: login[2]!} : {kind: 'login-mismatch', host, current}
    }
    return /^https?:\/\//i.test(text) ? {kind: 'url', url: text} : {kind: 'text', text}
}

/** 调起扫码，扫到内容才回调 */
export function openScanner(callback: (text: string) => void): void {
    appModule('eeui')?.openScaner({}, result => {
        if (result.status === 'success' && result.text) {
            callback(result.text)
        }
    })
}
