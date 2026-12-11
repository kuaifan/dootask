/**
 * 应用中心的管理员设置（system/setting/{meeting|thirdaccess|email|apppush|checkin}）：
 * 会议、LDAP、邮件通知、APP 推送、签到设置共用的读写方式，以及签到时间的推算规则
 * - 每个接口 type=all 取、type=save 存（整体覆盖），存完返回最新数据
 */
import {onMounted, ref, type Ref} from 'vue'
import {post, type ApiData} from '@/api/client'
import {alertApiError, toastApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'

export type AdminSettingName = 'meeting' | 'thirdaccess' | 'email' | 'apppush' | 'checkin'

type Switch = 'open' | 'close'

export type MeetingForm = {
    open: Switch
    appid: string
    app_certificate: string
    api_key: string
    api_secret: string
}

export type LdapLoginAttr = 'cn' | 'uid' | 'mail' | 'sAMAccountName' | 'userPrincipalName'

export type LdapForm = {
    ldap_open: Switch
    ldap_host: string
    ldap_port: number | null
    ldap_base_dn: string
    ldap_user_dn: string
    ldap_password: string
    ldap_login_attr: LdapLoginAttr
    ldap_sync_local: Switch
}

export type EmailForm = {
    smtp_server: string
    port: string
    account: string
    password: string
    reg_verify: Switch
    notice_msg: Switch
    /** 每项是 [开始, 结束]，没选时为空数组 */
    msg_unread_time_ranges: string[][]
    msg_unread_user_minute: number | null
    msg_unread_group_minute: number | null
    ignore_addr: string
}

export type AppPushContentMode = 'full' | 'privacy' | 'custom'

export type AppPushForm = {
    doopush: 'system' | 'custom' | 'close'
    doopush_app_id: string
    doopush_app_secret: string
    doopush_base_url: string
    content_mode: AppPushContentMode
    custom_title: string
    custom_content: string
    custom_group_enable: Switch
    custom_group_title: string
    custom_group_content: string
}

export const APP_PUSH_MAX_TITLE = 100
export const APP_PUSH_MAX_CONTENT = 200

export type MapType = 'baidu' | 'amap' | 'tencent'

export interface MapPoint {
    lng?: number
    lat?: number
    radius: number
}

export type CheckinMode = 'face' | 'auto' | 'locat' | 'manual'

export type CheckinForm = {
    open: Switch
    time: string[]
    advance: number | null
    delay: number | null
    remindin: number | null
    remindexceed: number | null
    edit: Switch
    face_upload: Switch
    face_remark: string
    face_retip: Switch
    locat_remark: string
    locat_map_type: MapType
    locat_bd_lbs_key: string
    locat_bd_lbs_point: MapPoint
    locat_amap_key: string
    locat_amap_point: MapPoint
    locat_tencent_key: string
    locat_tencent_point: MapPoint
    manual_remark: string
    modes: CheckinMode[]
    /** WiFi 签到安装命令里的密钥，保存时原样带回，否则后端会重新生成 */
    key: string
}

export const MAX_TIME_RANGES = 5

/** 按默认值的类型把接口数据整理成表单：字符串、数字各自转换，数组 / 对象类型不符时用默认值 */
export function fillForm<T extends Record<string, unknown>>(defaults: T, data: Record<string, unknown>): T {
    const form: Record<string, unknown> = {}
    for (const [key, fallback] of Object.entries(defaults)) {
        const value = data[key]
        if (typeof fallback === 'string') {
            form[key] = value === undefined || value === null || value === '' ? fallback : String(value)
        } else if (typeof fallback === 'number') {
            const number = Number(value)
            form[key] = value === '' || value === null || !Number.isFinite(number) ? fallback : number
        } else if (Array.isArray(fallback)) {
            form[key] = Array.isArray(value) ? structuredClone(value) : structuredClone(fallback)
        } else {
            form[key] = value && typeof value === 'object' && !Array.isArray(value) ? structuredClone(value) : structuredClone(fallback)
        }
    }
    return form as T
}

export const MEETING_DEFAULTS: MeetingForm = {open: 'close', appid: '', app_certificate: '', api_key: '', api_secret: ''}

export const LDAP_DEFAULTS: LdapForm = {
    ldap_open: 'close',
    ldap_host: '',
    ldap_port: 389,
    ldap_base_dn: '',
    ldap_user_dn: '',
    ldap_password: '',
    ldap_login_attr: 'cn',
    ldap_sync_local: 'close',
}

export const EMAIL_DEFAULTS: EmailForm = {
    smtp_server: '',
    port: '',
    account: '',
    password: '',
    reg_verify: 'close',
    notice_msg: 'close',
    msg_unread_time_ranges: [[]],
    msg_unread_user_minute: -1,
    msg_unread_group_minute: -1,
    ignore_addr: '',
}

export const APP_PUSH_DEFAULTS: AppPushForm = {
    doopush: 'system',
    doopush_app_id: '',
    doopush_app_secret: '',
    doopush_base_url: '',
    content_mode: 'full',
    custom_title: '',
    custom_content: '',
    custom_group_enable: 'close',
    custom_group_title: '',
    custom_group_content: '',
}

export type AppPushPreviewSample = {
    app: string
    sender: string
    group: string
    content: string
    privacyBody: string
}

function singleLine(text: string): string {
    return text.replace(/\r\n|\r|\n/g, '').trim()
}

/**
 * 与后端 PushContentFormatter::format 保持一致的实时预览渲染（单次替换，空值安全兜底）
 */
export function formatAppPushPreview(form: AppPushForm, sample: AppPushPreviewSample, isGroup: boolean): {title: string, body: string} {
    const app = singleLine(sample.app) || 'DooTask'
    const sender = singleLine(sample.sender)
    const group = isGroup ? singleLine(sample.group) : ''
    const content = singleLine(sample.content)

    if (form.content_mode === 'full') {
        if (isGroup) {
            return {
                title: group || sender,
                body: sender ? `${sender}: ${content}` : content,
            }
        }
        return {title: sender, body: content}
    }

    if (form.content_mode === 'privacy') {
        return {title: app, body: sample.privacyBody}
    }

    const useGroup = isGroup && form.custom_group_enable === 'open'
    const titleTpl = useGroup ? form.custom_group_title : form.custom_title
    const contentTpl = useGroup ? form.custom_group_content : form.custom_content
    const vars: Record<string, string> = {
        app,
        dialog: isGroup ? (group || sender) : sender,
        sender,
        group,
        content,
    }
    const render = (tpl: string) => singleLine(tpl.replace(/\{(app|dialog|sender|group|content)\}/g, (_, key: string) => vars[key] ?? ''))
    return {
        title: render(titleTpl) || app,
        body: render(contentTpl) || sample.privacyBody,
    }
}

export const CHECKIN_DEFAULTS: CheckinForm = {
    open: 'close',
    time: ['09:00', '18:00'],
    advance: 120,
    delay: 120,
    remindin: 5,
    remindexceed: 10,
    edit: 'close',
    face_upload: 'close',
    face_remark: '',
    face_retip: 'open',
    locat_remark: '',
    locat_map_type: 'baidu',
    locat_bd_lbs_key: '',
    locat_bd_lbs_point: {radius: 500},
    locat_amap_key: '',
    locat_amap_point: {radius: 500},
    locat_tencent_key: '',
    locat_tencent_point: {radius: 500},
    manual_remark: '',
    modes: [],
    key: '',
}

/** 签到设置接口额外返回 WiFi 安装命令（新客户端是 base64） */
export function decodeCommand(value: unknown): string {
    const text = String(value ?? '')
    try {
        return new TextDecoder().decode(Uint8Array.from(atob(text), char => char.charCodeAt(0)))
    } catch {
        return text
    }
}

/**
 * 管理员设置表单：进来时取数据，submit 保存并提示「修改成功」，reset 恢复到上次取到的数据
 * - normalize 把接口数据整理成表单；onData 拿原始数据（取额外字段，如签到的安装命令）
 */
export function useAdminSetting<T extends Record<string, unknown>>(
    name: AdminSettingName,
    defaults: T,
    onData?: (data: Record<string, unknown>) => void,
) {
    const form = ref(null) as Ref<T | null>
    const loading = ref(false)
    let backup: T | null = null

    async function request(type: 'all' | 'save', data: ApiData = {}) {
        const {data: result} = await post<Record<string, unknown>>(`system/setting/${name}`, {...data, type})
        const raw = result ?? {}
        backup = fillForm(defaults, raw)
        form.value = structuredClone(backup)
        onData?.(raw)
    }

    async function submit() {
        if (!form.value || loading.value) {
            return
        }
        loading.value = true
        try {
            await request('save', form.value)
            toast.success($L('修改成功'))
        } catch (error) {
            alertApiError(error)
        } finally {
            loading.value = false
        }
    }

    function reset() {
        form.value = backup && structuredClone(backup)
    }

    onMounted(() => {
        request('all').catch(toastApiError)
    })

    return {form, loading, submit, reset}
}

/** LDAP 测试链接：成功返回接口给的提示 */
export async function testLdap(form: LdapForm): Promise<string> {
    const {msg} = await post('system/setting/thirdaccess', {...form, type: 'testldap'})
    return msg
}

/** 用当前填写的 SMTP 配置给 to 发测试邮件，成功返回接口给的提示 */
export async function testEmail(form: EmailForm, to: string): Promise<string> {
    const {msg} = await post('system/email/check', {...form, to})
    return msg
}

/* ---------- 定位签到 ---------- */

/** 每种地图的 Key 与允许签到位置在表单里的字段 */
export const MAP_FIELDS = {
    baidu: {key: 'locat_bd_lbs_key', point: 'locat_bd_lbs_point'},
    amap: {key: 'locat_amap_key', point: 'locat_amap_point'},
    tencent: {key: 'locat_tencent_key', point: 'locat_tencent_point'},
} as const satisfies Record<MapType, {key: keyof CheckinForm, point: keyof CheckinForm}>

export const RADIUS_MIN = 50
export const RADIUS_MAX = 5000

/** 后端存的点位字段是字符串（表单提交时数字被转成了字符串），读出来转回数字；没有半径用最小值 */
export function toMapPoint(value: unknown): MapPoint {
    const data = value && typeof value === 'object' ? value as Record<string, unknown> : {}
    const number = (raw: unknown) => {
        const result = parseFloat(String(raw))
        return Number.isFinite(result) ? result : undefined
    }
    const lng = number(data['lng'])
    const lat = number(data['lat'])
    return {
        ...lng !== undefined && lat !== undefined ? {lng, lat} : {},
        radius: Math.round(number(data['radius']) ?? RADIUS_MIN),
    }
}

/** 选点页地址（public/tools/map/select_{type}.html）：带上 Key、当前中心点与半径 */
export function mapSelectPath(type: MapType, key: string, point: MapPoint): string {
    const params = new URLSearchParams({key, radius: String(point.radius)})
    if (point.lng && point.lat) {
        params.set('point', `${point.lng},${point.lat}`)
    }
    return `../tools/map/select_${type}.html?${params}`
}

/** 选点页发回的消息（{type}_lbs_select_point）：经纬度是字符串 */
export function parseMapMessage(type: MapType, data: unknown): MapPoint | null {
    if (!data || typeof data !== 'object') {
        return null
    }
    const message = data as Record<string, unknown>
    if (message['action'] !== `${type}_lbs_select_point`) {
        return null
    }
    const lng = parseFloat(String(message['longitude']))
    const lat = parseFloat(String(message['latitude']))
    const radius = parseInt(String(message['radius']), 10)
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
        return null
    }
    return {lng, lat, radius: Number.isFinite(radius) ? radius : RADIUS_MIN}
}

/* ---------- 签到时间 ---------- */

const DAY_MINUTES = 24 * 60

function toMinutes(time: string): number {
    const [hour = 0, minute = 0] = time.split(':').map(Number)
    return hour * 60 + minute
}

function formatMinutes(minutes: number): string {
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/**
 * 最早 / 最晚可签到的时刻：签到开始时间往前推 advance 分钟、结束时间往后推 delay 分钟
 * 跨天时 day 为 -1（前日）/ 1（次日）；没设时间或分钟数不大于 0 时为 null
 */
export function shiftTime(time: string | undefined, minutes: number | null, direction: -1 | 1): {time: string, day: -1 | 0 | 1} | null {
    if (!time || !minutes || minutes <= 0) {
        return null
    }
    const total = toMinutes(time) + direction * minutes
    if (total < 0) {
        return {time: formatMinutes(total + DAY_MINUTES), day: -1}
    }
    if (total >= DAY_MINUTES) {
        return {time: formatMinutes(total - DAY_MINUTES), day: 1}
    }
    return {time: formatMinutes(total), day: 0}
}

/**
 * 提前、延后两者之和要小于一天减去班次时长（后端同样校验）：给定另一边的分钟数，把这一边压回上限
 * 签到时间不完整时不限制
 */
export function clampOffset(value: number | null, time: string[], other: number | null): number | null {
    if (value === null || time.length < 2 || !time[0] || !time[1]) {
        return value
    }
    let shift = toMinutes(time[1]) - toMinutes(time[0])
    if (shift <= 0) {
        shift += DAY_MINUTES
    }
    const max = DAY_MINUTES - shift - (other ?? 0) - 1
    return Math.min(value, Math.max(max, 0))
}
