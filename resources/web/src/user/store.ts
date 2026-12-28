/**
 * 当前登录用户：身份（userid、token）和资料
 * - 存 IndexedDB 的 userInfo（与旧版同一个键，升级后保持登录）
 * - Electron 子窗口、App 子页面的 WebView 只读不写，以主窗口为准
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {languageName} from '@/i18n'
import {appSend} from '@/platform/app'
import {isSecondaryPage} from '@/platform/page'
import {apiUrl} from '@/platform/url'
import {idbGet, idbSet} from '@/storage/idb'

/** 用到哪个字段再登记类型 */
export interface UserInfo {
    userid: number
    token: string
    /** 身份，含 'admin' 为管理员 */
    identity?: string[]
    email?: string
    nickname?: string
    userimg?: string
    /** 1：要求修改密码（首次登录、管理员重置后） */
    changepass?: number
    [key: string]: unknown
}

declare module '@/storage/idb' {
    interface IdbSchema {
        userInfo: UserInfo
    }
}

const GUEST: UserInfo = {userid: 0, token: ''}

const APP_LANGUAGE: Partial<Record<string, string>> = {'zh': 'zh-Hans', 'zh-CHT': 'zh-Hant'}

/** 网页当前语言对应的 App 原生语言代码 */
export function appLanguage(): string {
    return APP_LANGUAGE[languageName] ?? languageName
}

function normalize(value: Partial<UserInfo>): UserInfo {
    const userid = Number(value.userid) || 0
    return {...value, userid, token: userid > 0 ? String(value.token ?? '') : ''}
}

export const useUserStore = defineStore('user', () => {
    const info = ref<UserInfo>(GUEST)
    /** 最近一次失效的旧 token（Electron 子窗口点击刷新时据此避免反复读回同一旧 token） */
    const expiredToken = ref('')

    const userId = computed(() => info.value.userid)
    const token = computed(() => info.value.token)
    const isAdmin = computed(() => info.value.identity?.includes('admin') ?? false)

    // 告诉 App 原生分享、上传用的地址（带 token）；二级页只读不写，避免旧 token 覆盖主页面配置
    function notifyApp() {
        if (isSecondaryPage()) {
            return
        }
        const query = `?token=${encodeURIComponent(token.value)}`
        appSend('userChatList', {
            language: appLanguage(),
            url: apiUrl('users/share/list') + query,
        })
        appSend('userUploadUrl', {
            dirUrl: apiUrl('file/content/upload') + query,
            chatUrl: apiUrl('dialog/msg/sendfiles') + query,
        })
    }

    /**
     * 保存用户（登录、刷新资料）；没有 token 时沿用当前 token
     */
    async function save(value: Partial<UserInfo>): Promise<void> {
        info.value = normalize({...value, token: value.token || token.value})
        if (info.value.token) {
            expiredToken.value = ''
        }
        if (!isSecondaryPage()) {
            await idbSet('userInfo', info.value)
        }
        notifyApp()
    }

    /**
     * 从本地读出上次登录的用户
     */
    async function restore(): Promise<void> {
        info.value = normalize(await idbGet('userInfo') ?? GUEST)
        if (info.value.token && info.value.token !== expiredToken.value) {
            expiredToken.value = ''
        }
        notifyApp()
    }

    /**
     * 身份失效：清空内存态；主页面同步清空共享 IDB 凭据并通知 App，避免重启或子窗口刷新反复读回旧 Token
     */
    function expire(): void {
        if (info.value.token) {
            expiredToken.value = info.value.token
        }
        info.value = {...info.value, userid: 0, token: ''}
        if (!isSecondaryPage()) {
            void Promise.resolve(idbSet('userInfo', info.value)).catch(error => console.warn('[user]', error))
        }
        notifyApp()
    }

    return {info, userId, token, expiredToken, isAdmin, save, restore, expire}
})
