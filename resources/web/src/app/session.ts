/**
 * 会话：启动初始化、登录、退出登录
 */
import {launchUser} from './launch'
import './cache-readers'
import {destroyChildWindows} from '@/platform/electron'
import {isSecondaryPage} from '@/platform/page'
import {idbGet, idbSet} from '@/storage/idb'
import {useSystemStore} from '@/system/settings'
import {fetchUserInfo, logoutRequest} from '@/user/api'
import {useUserStore, type UserInfo} from '@/user/store'
import {clearCache, getClientId, loadCache, type CacheScope} from './cache'
import {loadBasicData, onBasicData} from './basic-data'
import {goForward} from './navigation'
import {router} from './router'
import {appStatus} from './status'

/**
 * 启动初始化：地址栏带来的身份 → 缓存 → 系统设置
 * 返回 true 表示这次启动清了缓存（用户手动清除），界面提示"清除成功"
 */
export async function initSession(scopes?: readonly CacheScope[]): Promise<boolean> {
    const secondary = isSecondaryPage()
    if (launchUser && !secondary) {
        await idbSet('userInfo', {...await idbGet('userInfo'), ...launchUser})
    }
    const [cleared] = await Promise.all([loadCache(scopes), getClientId()])
    if (launchUser && secondary) {
        await useUserStore().save({...useUserStore().info, ...launchUser})
    }
    useSystemStore().load().catch(error => console.warn('[system]', error))
    loadBasicData()
    return cleared
}

/**
 * 登录成功：清掉上一个用户的缓存，换成新用户，拉基础数据
 */
export async function signIn(info: Partial<UserInfo>): Promise<void> {
    await clearCache(info)
    appStatus.authExpired = ''
    loadBasicData()
}

/**
 * 刷新当前用户资料
 */
export async function refreshUserInfo(): Promise<void> {
    await useUserStore().save(await fetchUserInfo())
}

// 启动、登录、重连、回到前台时刷新一次用户资料（同旧版进入主界面时拉 users/info）：
// 登录接口返回的资料不含 managed_departments 等字段，不刷新的话负责人视角、部门总览一直不出现
onBasicData(refreshUserInfo)

/**
 * 退出登录：通知服务端（失败也继续）→ 清缓存 → 跳登录页，带上当前地址供登录后返回
 */
export async function signOut(returnHere = true): Promise<void> {
    await logoutRequest().catch(error => console.warn('[logout]', error))
    await clearCache({userid: 0, token: ''})
    appStatus.authExpired = ''
    if (!isSecondaryPage()) {
        destroyChildWindows()
    }
    const from = returnHere && !['/', '/login'].includes(router.currentRoute.value.path) ? window.location.href : ''
    goForward({name: 'login', query: from ? {from} : {}}, true)
}
