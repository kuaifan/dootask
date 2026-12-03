/**
 * License 授权（system/license、license/*）：离线 License 与在线授权的数据、匹配判断、告警规则、在线数据缓存
 */
import {post} from '@/api/client'
import {$L} from '@/i18n'

export interface OfflineInfo {
    sn?: string
    mac?: string[]
    ip?: string[]
    domain?: string[]
    people?: number
    expired_at?: string
    created_at?: string
}

export type OnlineStage = 'active' | 'reminder' | 'frozen' | 'revoked'

export interface OnlineStatus {
    mode: 'online' | 'offline'
    account?: string
    plan?: string
    people?: number
    valid_until?: string | null
    status?: OnlineStage
    error_count?: number
}

export interface LicenseData {
    license: string
    info: OfflineInfo
    macs: string[]
    doo_sn: string
    user_count: number
    /** 服务端给的问题提示（已是中文原文） */
    error: string[]
    online: OnlineStatus
}

export interface LicenseCandidate {
    entitlement_id: number
    plan?: string
    people?: number
    occupied_by_self?: boolean
    duration_type?: string
    valid_until?: string | null
}

function toList(value: string | string[] | undefined): string[] {
    return Array.isArray(value) ? value : [value ?? '']
}

/** 两边有任一相同值 */
export function intersects(a: string | string[] | undefined, b: string | string[] | undefined): boolean {
    const right = toList(b)
    return toList(a).some(item => right.includes(item))
}

/** 列表用逗号连接，空时显示「无限制」 */
export function joinInfo(value: string | string[] | undefined): string {
    const text = Array.isArray(value) ? value.join(',') : value
    return text || $L('无限制')
}

/** License 里的 SN / MAC 是否与本机一致；License 还没取到时当作一致，避免误报 */
export function deviceMatch(data: LicenseData): {sn: boolean, mac: boolean} {
    return {
        sn: !data.info.sn || intersects(data.doo_sn, data.info.sn),
        mac: !data.info.mac?.length || intersects(data.macs, data.info.mac),
    }
}

/**
 * 有效离线授权：没走在线授权，且设了绑定本机的付费 License
 * 1~3 人的默认 / 试用档或 SN、MAC 与本机不符的，在本机没有意义，算无效
 * 决定进页面默认停在哪个标签，以及绑定在线前要不要确认替换
 */
export function offlineValid(data: LicenseData): boolean {
    if (data.online.mode === 'online' || !data.license.trim()) {
        return false
    }
    const people = Number(data.info.people) || 0
    return !(people >= 1 && people <= 3) && intersects(data.doo_sn, data.info.sn) && intersects(data.macs, data.info.mac)
}

export type LicenseHealth = 'ok' | 'warning' | 'error'

export function onlineHealth(data: LicenseData): LicenseHealth {
    const status = data.online.status
    const match = deviceMatch(data)
    if (status === 'revoked' || status === 'frozen' || !match.sn) {
        return 'error'
    }
    return status === 'reminder' || !match.mac ? 'warning' : 'ok'
}

export interface OnlineAlert {
    type: 'warning' | 'danger'
    title: string
    desc: string
    /** 要重新登录才能恢复 */
    relogin: boolean
}

/** 在线授权的告警：正常时没有 */
export function onlineAlert(data: LicenseData): OnlineAlert | null {
    if (data.online.mode !== 'online') {
        return null
    }
    const match = deviceMatch(data)
    const status = data.online.status
    if (!match.sn) {
        return {
            type: 'danger',
            title: $L('授权与当前设备不匹配'),
            desc: $L('检测到设备标识（SN）已变更，在线授权可能已失效。请重新登录授权，或先在原设备退出以释放座位。'),
            relogin: true,
        }
    }
    if (status === 'frozen') {
        return {type: 'danger', title: $L('在线授权已过期'), desc: $L('新增用户已受限，请尽快联网以自动续期恢复。'), relogin: false}
    }
    if (!match.mac) {
        return {type: 'warning', title: $L('检测到网卡（MAC）变化'), desc: $L('系统会在下次续期时自动恢复授权，通常无需处理。'), relogin: false}
    }
    if (status === 'reminder') {
        return (data.online.error_count ?? 0) > 0
            ? {type: 'warning', title: $L('续期失败，请检查网络'), desc: $L('授权仍然有效，联网后会自动续期恢复。'), relogin: false}
            : {type: 'warning', title: $L('授权即将到期'), desc: $L('请保持联网，系统会自动为你续期。'), relogin: false}
    }
    return null
}

export function stageText(status: OnlineStage | undefined): string {
    switch (status) {
        case 'active': return $L('生效中')
        case 'reminder': return $L('即将到期')
        case 'frozen': return $L('已过期')
        case 'revoked': return $L('已吊销')
        default: return status || '-'
    }
}

/** 在线授权数据缓存：进页面先用缓存秒开，按站点区分 */
const cacheKey = () => `license-online-cache::${window.location.host}`

export function readOnlineCache(): OnlineStatus | null {
    try {
        const cached = JSON.parse(window.localStorage.getItem(cacheKey()) ?? 'null') as OnlineStatus | null
        return cached?.mode === 'online' ? cached : null
    } catch {
        return null
    }
}

export function writeOnlineCache(online: OnlineStatus): void {
    try {
        if (online.mode === 'online') {
            window.localStorage.setItem(cacheKey(), JSON.stringify(online))
        } else {
            window.localStorage.removeItem(cacheKey())
        }
    } catch {
        // 存储不可用时不缓存
    }
}

export async function fetchLicense(): Promise<LicenseData> {
    const {data} = await post<LicenseData>('system/license', {type: 'get'})
    return data
}

export async function saveLicense(license: string): Promise<LicenseData> {
    const {data} = await post<LicenseData>('system/license', {type: 'save', license})
    return data
}

/** 后台续期刷新，失败不提示 */
export async function refreshOnlineLicense(): Promise<void> {
    await post('license/refresh', undefined, {checkNetwork: false})
}

export async function sendLicenseCode(email: string): Promise<string> {
    const {data} = await post<{email?: string}>('license/email/send', {email}, {spinner: true})
    return data?.email ?? ''
}

/** 本机有多条可用授权时返回候选，让用户选一条再确认 */
export async function loginLicense(email: string, code: string): Promise<LicenseCandidate[] | null> {
    const {data} = await post<{select_required?: boolean, candidates?: LicenseCandidate[]}>('license/login', {email, code})
    return data?.select_required ? data.candidates ?? [] : null
}

export async function confirmLicenseLogin(email: string, code: string, entitlementId: number): Promise<void> {
    await post('license/login/confirm', {email, code, entitlement_id: entitlementId})
}

export async function trialLicense(email: string, code: string): Promise<void> {
    await post('license/trial', {email, code})
}

export async function logoutLicense(): Promise<void> {
    await post('license/logout')
}
