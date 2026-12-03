/**
 * 登录页的本地记录（键名沿用旧版，清缓存时保留）
 */
import {idbGet, idbSet} from '@/storage/idb'

declare module '@/storage/idb' {
    interface IdbSchema {
        /** 上次登录的帐号 */
        cacheLoginEmail: string
        /** 'no'：App 已同意隐私协议 */
        cachePrivacyShow: string
    }
}

export async function lastLoginEmail(): Promise<string> {
    return await idbGet('cacheLoginEmail') ?? ''
}

export function rememberLoginEmail(email: string): Promise<void> {
    return idbSet('cacheLoginEmail', email)
}

export async function privacyAgreed(): Promise<boolean> {
    return await idbGet('cachePrivacyShow') === 'no'
}

export function agreePrivacy(): Promise<void> {
    return idbSet('cachePrivacyShow', 'no')
}
