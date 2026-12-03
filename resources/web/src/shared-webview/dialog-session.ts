/**
 * App 原生会话页在网页里的会话（session 为原生页面级随机串，见 bridge.md「会话」）
 * - 每个会话记着看的范围（整个会话 / 回复线程 / 按类型筛选）和上次推给原生的签名（只推变化）
 * - 各数据接口按 session 找会话、按 id 找会话里的消息，找不到时报错
 */
import type {EffectScope, Ref} from 'vue'
import {useMessageStore} from '@/dialog/messages'
import {useDialogStore} from '@/dialog/store'
import type {DialogMessage} from '@/dialog/types'

export const MSG_TYPES = ['tag', 'todo', 'image', 'file', 'link'] as const

export type MsgFilter = typeof MSG_TYPES[number] | ''

export interface DialogSession {
    session: string
    dialogId: number
    /** 回复线程的根消息，0 为整个会话 */
    thread: number
    /** 按类型筛选，空为全部 */
    type: MsgFilter
    /** 线程、筛选的分页：更早一页的锚点（0 为已到头）与已取回的最小 id */
    earlier: number
    floor: number
    /** 会话的监听（关闭时一并停掉） */
    scope: EffectScope
    /** AI 分段会话：打开的分段以外还有未读（历史会话按钮的红点） */
    historyUnread: Ref<boolean>
    /** 上次推送的签名：消息 id → 签名、用户 id → 签名（'' 为正在取资料）、会话信息 */
    msgs: Map<number, string>
    users: Map<number, string>
    dialog: string
}

export const sessions = new Map<string, DialogSession>()

export function invalidParams(): never {
    throw new Error('Invalid params')
}

export function requireSession(session: unknown): DialogSession {
    const state = sessions.get(String(session ?? ''))
    if (!state) {
        throw new Error('Session closed')
    }
    return state
}

/** 会话里已发出的消息 */
export function sessionMsg(session: unknown, id: unknown): DialogMessage {
    const {dialogId} = requireSession(session)
    const message = useMessageStore().find(Number(id))
    if (!message || message.dialog_id !== dialogId) {
        invalidParams()
    }
    return message
}

/** 线程、筛选只看一部分消息 */
export function isFiltered(state: DialogSession): boolean {
    return state.thread > 0 || !!state.type
}

/** AI 会话只显示当前分段的消息，规则同网页端 buildRows；没分段的消息（session_id 为 0）都显示 */
export function sessionFilter(dialogId: number) {
    const sessionId = useDialogStore().find(dialogId)?.session_id ?? 0
    return (item: DialogMessage) => !sessionId || !item.session_id || item.session_id === sessionId
}
