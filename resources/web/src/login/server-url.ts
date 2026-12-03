/**
 * 客户端（Electron / App）设置服务器地址（SSO 登录）
 * 网页版用当前站点，不需要设置
 */
import {ApiError, API_NETWORK_ERROR, get} from '@/api/client'
import {$L} from '@/i18n'
import {isClient} from '@/platform/env'
import {reloadPage} from '@/platform/page'
import {hasServer} from '@/platform/url'
import {idbGet, idbSet} from '@/storage/idb'

/** 客户端还没设置服务器 */
export function needServer(): boolean {
    return isClient && !hasServer()
}

/**
 * 用户输入转成接口根地址：补 /api/，没写协议的先按 https
 */
export function toApiUrl(value: string): string {
    let url = value.trim()
    if (!/\/api\/$/.test(url)) {
        url += url.endsWith('/') ? 'api/' : '/api/'
    }
    return /^https?:\/\//i.test(url) ? url : `https://${url}`
}

/** 输入框里显示的地址：去掉 /api/ 和 http://（https 保留，表示是用户手动写的） */
export function toInputValue(apiUrl: string): string {
    return apiUrl.replace(/\/api\/$/, '').replace(/^http:\/\//, '')
}

/**
 * 校验服务器并返回接口根地址；没写协议时 https 连不上自动改试 http
 * 失败抛出可直接展示的错误信息
 */
export async function checkServer(value: string): Promise<string> {
    const url = toApiUrl(value)
    try {
        const {data} = await get<Record<string, unknown>>(`${url}system/setting`, undefined, {checkNetwork: false})
        if (data['server_version'] === undefined && data['all_group_mute'] === undefined) {
            throw new Error($L('服务器（(*)）版本过低', new URL(url).host))
        }
        return url
    } catch (error) {
        if (error instanceof ApiError && error.ret === API_NETWORK_ERROR) {
            if (!/^https?:\/\//i.test(value)) {
                return checkServer(`http://${value}`)
            }
            throw new Error($L('服务器地址无效'))
        }
        throw error
    }
}

/** 已保存的服务器地址 */
export async function savedServerUrl(): Promise<string> {
    return await idbGet('cacheServerUrl') ?? ''
}

/** 保存服务器地址（空串为清除），变了就整页刷新 */
export async function saveServerUrl(url: string): Promise<void> {
    if (url === await savedServerUrl()) {
        return
    }
    await idbSet('cacheServerUrl', url)
    reloadPage()
}
