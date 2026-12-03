/**
 * 用户相关接口
 */
import {get, post} from '@/api/client'
import type {UserInfo} from './store'

/** 当前用户资料；传 token 时用这个 token 查（如 /token 页） */
export async function fetchUserInfo(token?: string): Promise<UserInfo> {
    const {data} = await get<UserInfo>('users/info', undefined, token ? {headers: {token}} : undefined)
    return data
}

/** 修改资料 */
export async function editUserData(data: Partial<UserInfo>): Promise<void> {
    await post('users/editdata', data, {checkProfile: false})
}

/** 退出登录（6 秒超时，失败不提示） */
export async function logoutRequest(): Promise<void> {
    await get('users/logout', undefined, {timeout: 6000, checkNetwork: false, checkAuth: false})
}
