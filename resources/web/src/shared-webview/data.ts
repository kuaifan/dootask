/**
 * 原生页数据的通用转换与操作（会话、任务等各数据接口共用）
 * - 一组用户的基本信息：没缓存的先向服务器取，取不到的不返回；成员列表项（带在线状态与搜索用的 key）
 * - 原生上传文件消息的请求：地址、请求头（值均为字符串，空值不带）、表单字段、大小上限（字节）与大文件分片接口
 * - 用网页的单文件页打开文件（App 子页面，标题为文件名与大小）；文件消息的下载地址（带身份，权限与查看消息一致）
 * - 消息、会话资料里的微应用叠一层 H5 打开（未安装时报错）
 * - 任务时间的短格式：今年的到分钟，往年的只到日
 */
import {CHUNK_THRESHOLD} from '@/api/chunked-upload'
import {apiHeaders} from '@/api/client'
import {openWindow} from '@/app/open'
import {$L} from '@/i18n'
import {resolveMicroAppId} from '@/microapp/config'
import {openMicroApp} from '@/microapp/host'
import {useMicroAppStore} from '@/microapp/store'
import {apiUrl} from '@/platform/url'
import {serverNow} from '@/system/server-time'
import {useSystemStore} from '@/system/settings'
import {useUserBasicStore} from '@/user/basic'
import {isAiBotUser} from '@/user/bot'
import {useUserStore} from '@/user/store'
import {dayjs} from '@/utils/dayjs'
import {formatSize} from '@/utils/size'
import {toNativeUser, type NativeUser} from './user'

export async function loadNativeUsers(userids: readonly number[]): Promise<NativeUser[]> {
    const ids = [...new Set(userids.map(Number))].filter(userid => userid > 0)
    const basics = useUserBasicStore()
    await Promise.all(ids.map(userid => basics.load(userid)))
    return ids.map(toNativeUser).filter((user): user is NativeUser => !!user?.nickname)
}

/** 成员资料（服务端带 email、pinyin 的用户数据） */
export interface MemberSource {
    userid: number
    nickname?: string
    userimg?: string
    email?: string
    pinyin?: string
    bot?: number | boolean
    online?: boolean
}

/** 选人、@ 候选用的成员：key 为搜索用的昵称、邮箱、拼音 */
export function toNativeMember(item: MemberSource) {
    return {
        userid: item.userid,
        nickname: item.nickname || '',
        userimg: item.userimg || '',
        bot: !!item.bot,
        ai: isAiBotUser(item),
        online: !!item.online,
        key: `${item.nickname || ''} ${item.email || ''} ${item.pinyin || ''}`.toLowerCase(),
    }
}

export interface UploadTarget {
    url: string
    headers: Record<string, string>
    fields: Record<string, string>
    maxSize: number
    chunked: {threshold: number, baseUrl: string, sceneParams: Record<string, unknown>}
}

/** imageAttachment：图片也记为任务附件（任务传附件用） */
export function uploadTarget(dialogId: number, imageAttachment = false): UploadTarget {
    const headers = Object.fromEntries(Object.entries(apiHeaders()).filter(([, value]) => value).map(([key, value]) => [key, String(value)]))
    return {
        url: apiUrl('dialog/msg/sendfile'),
        headers,
        fields: imageAttachment ? {dialog_id: String(dialogId), image_attachment: '1'} : {dialog_id: String(dialogId)},
        maxSize: useSystemStore().uploadLimit * 1024,
        chunked: {
            threshold: CHUNK_THRESHOLD,
            baseUrl: apiUrl('upload/'),
            sceneParams: imageAttachment ? {dialog_ids: [dialogId], image_attachment: 1} : {dialog_ids: [dialogId]},
        },
    }
}

/** path 如 /single/file/msg/1 */
export function openFileWeb(path: string, name: string, size: number): void {
    openWindow(apiUrl(`..${path}`), {title: `${name} (${formatSize(size)})`})
}

export function msgFileUrl(msgId: number): string {
    const url = new URL(apiUrl('dialog/msg/download'))
    url.searchParams.set('msg_id', String(msgId))
    url.searchParams.set('token', useUserStore().token)
    return url.href
}

/** 原生页里打开应用（应用有自己的原生页，压在原生页上面）；没安装时报错给原生页提示 */
export async function openMicroAppFromNative(config: unknown): Promise<void> {
    const id = config && typeof config === 'object' ? String((config as {id?: unknown}).id ?? '') : ''
    if (!resolveMicroAppId(useMicroAppStore().ids, id)) {
        throw new Error($L('应用未安装'))
    }
    await openMicroApp(config)
}

export function formatTaskTime(date: string): string {
    const time = dayjs(date)
    if (!time.isValid()) {
        return date
    }
    return time.format(time.year() === serverNow().year() ? 'MM-DD HH:mm' : 'YYYY-MM-DD')
}
