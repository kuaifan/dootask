/**
 * 应用令牌（contract 第 3.1 节）：按应用向主程序换取，缓存在内存里
 * - 离过期不到 10 分钟时重新换；同一应用同时只换一次
 * - 换取时的登录 token 变了（退出、切换账号）就作废
 */
import {ApiError, get} from '@/api/client'
import {useUserStore} from '@/user/store'
import {HostError} from './protocol'

export interface AppToken {
    token: string
    /** 毫秒时间戳 */
    expiredAt: number
}

interface Entry extends AppToken {
    owner: string
}

/** 剩余不到这么久就重新换 */
export const RENEW_BEFORE = 10 * 60 * 1000

const cache = new Map<string, Entry>()
const inflight = new Map<string, Promise<AppToken>>()

async function issue(appid: string, owner: string): Promise<AppToken> {
    try {
        const {data} = await get<{token: string, expires_in: number}>('apps/token', {appid}, {checkAuth: false, spinner: false})
        const entry: Entry = {token: data.token, expiredAt: Date.now() + data.expires_in * 1000, owner}
        if (useUserStore().token === owner) {
            cache.set(appid, entry)
        }
        return {token: entry.token, expiredAt: entry.expiredAt}
    } catch (error) {
        throw new HostError('auth_failed', error instanceof ApiError ? error.message : String(error))
    }
}

/** 取应用令牌；renew 时不用缓存（接口返回令牌失效后重换） */
export function appToken(appid: string, renew = false): Promise<AppToken> {
    const owner = useUserStore().token
    const cached = cache.get(appid)
    if (!renew && cached && cached.owner === owner && cached.expiredAt - Date.now() > RENEW_BEFORE) {
        return Promise.resolve({token: cached.token, expiredAt: cached.expiredAt})
    }
    const key = `${appid}\n${owner}`
    let pending = inflight.get(key)
    if (!pending) {
        pending = issue(appid, owner).finally(() => inflight.delete(key))
        inflight.set(key, pending)
    }
    return pending
}

/** 丢掉应用的缓存令牌（卸载、更新、重装后） */
export function dropAppToken(appid: string): void {
    cache.delete(appid)
}
