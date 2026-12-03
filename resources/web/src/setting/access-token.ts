/**
 * 个人访问令牌（accesstoken/*）：给 MCP 客户端、脚本等外部程序用，明文只在创建时返回一次
 */
import {get, post} from '@/api/client'

export interface AccessToken {
    id: number
    name: string
    token_suffix: string
    expires_at: string | null
    expired: boolean
    last_used_at: string | null
    last_used_ip: string | null
    created_at: string
}

export interface AccessTokenList {
    list: AccessToken[]
    max: number
    max_expire_days: number
}

/** 有效期可选项（天），0 为永久 */
export const EXPIRE_OPTIONS = [30, 90, 180, 365, 0] as const

export async function fetchAccessTokens(): Promise<AccessTokenList> {
    const {data} = await get<AccessTokenList>('accesstoken/lists')
    return data
}

export async function createAccessToken(name: string, expireDays: number): Promise<AccessToken & {token: string}> {
    const {data} = await post<AccessToken & {token: string}>('accesstoken/create', {name, expire_days: expireDays})
    return data
}

export async function deleteAccessToken(id: number): Promise<string> {
    const {msg} = await post('accesstoken/delete', {id})
    return msg
}
