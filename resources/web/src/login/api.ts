/**
 * 登录页接口
 */
import {get, post} from '@/api/client'
import type {UserInfo} from '@/user/store'

export type LoginType = 'login' | 'reg'

export interface RegisterSetting {
    needInvite: boolean
    enabled: boolean
}

/** 是否开放注册、注册是否要邀请码 */
export async function fetchRegisterSetting(): Promise<RegisterSetting> {
    const {data} = await get<{need?: boolean, enabled?: boolean}>('users/reg/needinvite')
    // 旧服务端只返回 need，那时注册总是开放的
    return {needInvite: !!data.need, enabled: data.enabled === undefined || data.enabled}
}

/** 该帐号登录是否要图形验证码（不需要时接口返回失败） */
export async function needCaptcha(email: string): Promise<boolean> {
    try {
        await get('users/login/needcode', {email})
        return true
    } catch {
        return false
    }
}

export interface Captcha {
    key: string
    img: string
}

export async function fetchCaptcha(): Promise<Captcha> {
    const {data} = await get<Captcha>('users/login/codejson')
    return data
}

export interface LoginForm {
    type: LoginType
    email: string
    password: string
    code: string
    code_key: string
    invite: string
}

/** 失败时 ApiError.data.code：'need' 要验证码，'email' 帐号已注册（切回登录） */
export async function loginRequest(form: LoginForm): Promise<UserInfo> {
    const {data} = await post<UserInfo>('users/login', {...form})
    return data
}

/** 扫码登录轮询：手机端确认后返回用户信息，否则接口失败 */
export async function pollQrcode(code: string): Promise<UserInfo> {
    const {data} = await get<UserInfo>('users/login/qrcode', {code}, {checkNetwork: false})
    return data
}

/** 演示站的帐号密码（不是演示站时为空） */
export async function fetchDemoAccount(): Promise<{account: string, password: string} | null> {
    const {data} = await get<{account?: string, password?: string}>('system/demo')
    return data.account ? {account: data.account, password: data.password ?? ''} : null
}
