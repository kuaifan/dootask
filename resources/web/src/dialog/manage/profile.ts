/**
 * 会话资料：群头像 / 群名（dialog/group/edit）、机器人资料（users/bot/info、users/bot/edit）、AI 提示词（dialog/config）
 * - 群名只有个人群可改；全员群只有系统管理员能改（带 admin=1 走管理员校验）
 * - 机器人：主人可改全部，系统管理员改系统机器人只能改头像、名称（服务端不收其他字段）
 */
import {get, post} from '@/api/client'
import {$L} from '@/i18n'
import {useUserBasicStore} from '@/user/basic'
import type {ImageValue} from '@/upload/image'
import {useDialogStore} from '../store'
import type {Dialog} from '../types'

export const WEBHOOK_EVENTS = ['message', 'dialog_open', 'member_join', 'member_leave'] as const
export type WebhookEvent = typeof WEBHOOK_EVENTS[number]

export function webhookEventLabels(): Record<WebhookEvent, string> {
    return {
        message: $L('接收消息'),
        dialog_open: $L('打开会话'),
        member_join: $L('成员加入'),
        member_leave: $L('成员退出'),
    }
}

/** 机器人只有主人能改的设置 */
export interface BotSettings {
    clear_day: number
    webhook_url: string
    webhook_events: WebhookEvent[]
}

export interface BotInfo extends BotSettings {
    /** 系统机器人的名称（不是系统机器人为空） */
    system_name: string
}

/** 服务端存的地址当作一张已上传的图片（没有图片时为空数组） */
export function imageOf(url: string | undefined): ImageValue[] {
    return url ? [{url, path: url, thumb: url}] : []
}

export function canEditGroupName(dialog: Dialog, isAdmin: boolean): boolean {
    return dialog.group_type === 'all' ? isAdmin : dialog.group_type === 'user'
}

export async function saveGroup(dialog: Dialog, avatar: ImageValue[], name: string): Promise<string> {
    const {data, msg} = await get<Partial<Dialog>>('dialog/group/edit', {
        dialog_id: dialog.id,
        avatar: avatar[0]?.path ?? '',
        chat_name: name,
        ...dialog.group_type === 'all' ? {admin: 1} : {},
    })
    useDialogStore().save({...data, id: dialog.id})
    return msg
}

export async function loadBotInfo(botId: number): Promise<BotInfo> {
    const {data} = await get<Partial<BotInfo>>('users/bot/info', {id: botId})
    return {
        clear_day: data.clear_day ?? 0,
        webhook_url: data.webhook_url ?? '',
        webhook_events: (data.webhook_events ?? []).filter((item): item is WebhookEvent => WEBHOOK_EVENTS.includes(item)),
        system_name: data.system_name ?? '',
    }
}

/** 机器人编辑接口返回的资料 */
export interface SavedBot extends BotInfo {
    id: number
    name: string
    avatar: string
}

/** 机器人编辑接口收的字段：不带的不改；avatar 为服务端路径 */
export interface BotFields extends Partial<BotSettings> {
    name?: string
    avatar?: string
}

/**
 * 添加（botId 为 0）/ 修改机器人，同步用户缓存；dialogId 不为 0 时同步会话名
 */
export async function editBot(dialogId: number, botId: number, fields: BotFields): Promise<{bot: SavedBot, msg: string}> {
    const {data, msg} = await post<SavedBot>('users/bot/edit', {id: botId, ...fields})
    useUserBasicStore().save({userid: data.id, nickname: data.name, userimg: data.avatar})
    if (dialogId) {
        useDialogStore().save({id: dialogId, name: data.name})
    }
    return {bot: data, msg}
}

/** settings 为空表示不是主人，只改头像和名称 */
export function saveBot(dialogId: number, botId: number, avatar: ImageValue[], name: string, settings?: BotSettings): Promise<{bot: SavedBot, msg: string}> {
    return editBot(dialogId, botId, {avatar: avatar[0]?.path ?? '', name, ...settings})
}

export async function loadAiPrompt(dialogId: number): Promise<string> {
    const {data} = await get<{value?: string}>('dialog/config', {dialog_id: dialogId, type: 'ai_prompt'})
    return data.value ?? ''
}

export async function saveAiPrompt(dialogId: number, value: string): Promise<string> {
    const {msg} = await post('dialog/config/save', {dialog_id: dialogId, type: 'ai_prompt', value})
    return msg
}
