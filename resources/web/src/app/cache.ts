/**
 * 本地缓存的版本、清理和启动读取
 * - 缓存结构变了就改 CACHE_VERSION，用户下次打开时先清缓存再读
 * - 清缓存保留设置类数据（语言、主题、键盘、服务器地址、登录用户等），其余全部清掉
 * - 各领域用 onCacheRead 登记启动时要读的缓存，首屏先显示缓存再等接口刷新；登记的模块要列进 cache-readers.ts，启动读缓存前先加载
 */
import {restoreServerUrl} from '@/system/server'
import {idbClear, idbDelete, idbGet, idbSet, type IdbKey} from '@/storage/idb'
import {useUserStore, type UserInfo} from '@/user/store'

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheVersion: string
        /** 下次启动时清缓存：handle 用户手动清除（清完提示），login 刚登录 */
        clearCache: 'handle' | 'login'
        clientId: string
    }
}

// 旧前端是 v17，新前端的缓存结构不同，升级后清一次
const CACHE_VERSION = 'v18'

const KEEP_LOCAL = ['__system:themeConf__', '__system:languageName__', '__system:keyboardConf__']

// 键名沿用旧版
const KEEP_IDB: IdbKey[] = [
    'clientId',
    'cacheServerUrl',
    'userInfo',
    'cacheLoginEmail',
    'cachePrivacyShow',
    'cacheCalendarView',
    'cacheProjectParameter',
    'cacheFileSort',
    'cacheTranslationLanguage',
    'cacheTranslations',
    'cacheEmojis',
    'aiAssistant.model',
    'aiSearch',
]

export type CacheScope = 'core' | 'dialog' | 'task' | 'other'
type CacheReader = () => void | Promise<void>
const readers: {reader: CacheReader, scope: CacheScope}[] = []
/** 启动时的缓存已读过：之后才登记的（漏加到 cache-readers.ts 的懒加载模块）立即补读 */
let cacheRead = false

/** 登记启动时读缓存的函数（清缓存后重读时也会再调用）；scope 用于独立窗口按需优先读取 */
export function onCacheRead(reader: CacheReader, scope: CacheScope = 'other'): void {
    readers.push({reader, scope})
    if (cacheRead) {
        void reader()
    }
}

async function readCache(scopes?: readonly CacheScope[]): Promise<void> {
    await Promise.all([restoreServerUrl(), useUserStore().restore()])
    if (scopes) {
        const priority: CacheReader[] = []
        const deferred: CacheReader[] = []
        for (const item of readers) {
            (scopes.includes(item.scope) ? priority : deferred).push(item.reader)
        }
        await Promise.all(priority.map(reader => reader()))
        cacheRead = true
        void Promise.all(deferred.map(reader => reader()))
        return
    }
    await Promise.all(readers.map(({reader}) => reader()))
    cacheRead = true
}

/**
 * 清缓存后重新读取；传 user 时同时换成这个用户（登录）
 */
export async function clearCache(user?: Partial<UserInfo>): Promise<void> {
    const local = KEEP_LOCAL.map(key => [key, localStorage.getItem(key)] as const)
    localStorage.clear()
    for (const [key, value] of local) {
        if (value !== null) {
            localStorage.setItem(key, value)
        }
    }
    await idbClear(KEEP_IDB)
    await idbSet('cacheVersion', CACHE_VERSION)
    if (user) {
        await useUserStore().save(user)
    }
    await readCache()
}

/**
 * 下次启动时清缓存（整页跳转前调用）
 */
export function clearCacheOnNextLaunch(reason: 'handle' | 'login'): Promise<void> {
    return idbSet('clearCache', reason)
}

/**
 * 启动时：有清缓存标记或版本变了先清再读，否则直接读
 * 返回 true 表示这次是用户手动清的缓存（界面提示"清除成功"）
 */
export async function loadCache(scopes?: readonly CacheScope[]): Promise<boolean> {
    const [flag, version] = await Promise.all([idbGet('clearCache'), idbGet('cacheVersion')])
    if (flag) {
        await idbDelete('clearCache')
    }
    if (flag || (version && version !== CACHE_VERSION)) {
        await clearCache()
    } else {
        if (!version) {
            await idbSet('cacheVersion', CACHE_VERSION)
        }
        await readCache(scopes)
    }
    return flag === 'handle'
}

let clientId: Promise<string> | null = null

/**
 * 客户端 ID：首次启动随机生成并持久化（端到端加密的密钥口令、接口密钥都按它区分）
 */
export function getClientId(): Promise<string> {
    clientId ??= idbGet('clientId').then(async saved => {
        if (saved) {
            return saved
        }
        const id = Math.random().toString(36).slice(2, 8)
        await idbSet('clientId', id)
        return id
    })
    return clientId
}
