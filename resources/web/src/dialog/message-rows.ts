/**
 * 会话窗口里显示哪些消息（纯函数，便于测试）
 * - 按类型筛选：标注、待办、链接按标记筛，其余按消息分类（mtype）
 * - 回复列表（传了 msgId）：只显示这条消息和回复它的消息
 * - 自己撤回、还能重新编辑的消息，在已加载的范围内显示为占位（筛选类型、回复列表里不显示）
 * - 断档：相邻两条之间 prev_id / next_id 对不上，说明中间还有没拉到的消息
 */
import {$L} from '@/i18n'
import type {DialogWithdraw} from './drafts'
import type {Dialog, DialogMessage} from './types'

/** 类型标签栏的筛选值，'' 为全部消息 */
export type MessageType = '' | 'todo' | 'tag' | 'image' | 'file' | 'link' | 'text' | 'record' | 'meeting'

/** 系统消息：不显示头像气泡，居中一行灰字 */
export const SYSTEM_TYPES = ['tag', 'top', 'todo', 'notice', 'withdraw'] as const

/** 多选时不可选的消息 */
const UNSELECTABLE_TYPES = new Set<string>([...SYSTEM_TYPES, 'word-chain', 'vote', 'template'])

export function isSystemMessage(message: DialogMessage): boolean {
    return (SYSTEM_TYPES as readonly (string | undefined)[]).includes(message.type)
}

export function isSelectable(message: DialogMessage): boolean {
    return !UNSELECTABLE_TYPES.has(message.type ?? '')
}

export function matchType(message: DialogMessage, type: MessageType): boolean {
    if (!type) {
        return true
    }
    if (type === 'tag' || type === 'todo' || type === 'link') {
        return !!message[type]
    }
    return message.mtype === type
}

export interface RowsOptions {
    dialogId: number
    /** 回复列表：只显示这条消息和它的回复 */
    msgId: number
    type: MessageType
    userId: number
    /** 只显示这个分段的消息（AI 机器人私聊；0 不限，没有分段的消息总显示） */
    sessionId: number
}

/** 按 ID 正序排好的消息 */
export function buildRows(messages: readonly DialogMessage[], withdraws: readonly DialogWithdraw[], options: RowsOptions): DialogMessage[] {
    const {dialogId, msgId, type, userId, sessionId} = options
    const rows = messages.filter(item => item.dialog_id === dialogId
        && matchType(item, type)
        && (!msgId || item.reply_id === msgId)
        && (!sessionId || !item.session_id || item.session_id === sessionId))
    if (msgId) {
        const root = messages.find(item => item.id === msgId)
        if (root) {
            rows.push(root)
        }
    }
    if (!type && !msgId && rows.length > 0) {
        const ids = new Set(rows.map(({id}) => id))
        const minId = Math.min(...ids)
        // 只在已加载的范围内显示，免得挡住向上翻页的 prev_id
        for (const item of withdraws) {
            if (item.dialog_id === dialogId && item.id > minId && !ids.has(item.id)) {
                rows.push({id: item.id, dialog_id: dialogId, userid: userId, prev_id: item.prev_id, type: 'withdraw', msg: item.msg})
            }
        }
    }
    return rows.sort((a, b) => a.id - b.id)
}

export interface Gap {
    prev_id?: number
    next_id?: number
}

/** 第 index 条前后的断档（列表首尾不算，首尾由翻页处理） */
export function findGaps(rows: readonly DialogMessage[], index: number): Gap[] {
    const row = rows[index]
    if (!row) {
        return []
    }
    const gaps: Gap[] = []
    const next = rows[index + 1]
    if (row.next_id && next && next.id !== row.next_id) {
        gaps.push({next_id: row.next_id})
    }
    const prev = rows[index - 1]
    if (row.prev_id && prev && prev.id !== row.prev_id) {
        gaps.push({prev_id: row.prev_id})
    }
    return gaps
}

export interface PositionHint {
    type: 'unread' | 'mention'
    label: string
    msgId: number
}

/**
 * 右上角的定位提示："未读消息 N 条"（第一条未读在画面上方时）或"@我的消息"
 * - rest：要提示的未读数（调用方去掉打开后新来的；AI 分段会话只算当前分段的）
 * - unreadFirst：画面上方的第一条未读，0 表示不在上方
 * - 有 @我 时优先 @我
 */
export function positionHint(dialog: Dialog, rest: number, unreadFirst: number): PositionHint | null {
    const hints: PositionHint[] = []
    if (unreadFirst) {
        hints.push({type: 'unread', label: $L('未读消息(*)条', rest), msgId: unreadFirst})
    }
    for (const msgId of dialog.mention_ids ?? []) {
        hints.push({type: 'mention', label: $L('@我的消息'), msgId})
    }
    if (rest <= 0 || hints.length === 0) {
        return null
    }
    return hints.find(item => item.type === (dialog.mention ? 'mention' : 'unread')) ?? hints[0]!
}

/** 纯表情消息：一个表情包或 1–3 个 emoji，去掉气泡背景并放大 */
export function emojiSize(message: DialogMessage): 'emoticon' | 1 | 2 | 3 | 0 {
    if (message.type !== 'text' || message.reply_id || message.emoji?.length) {
        return 0
    }
    const text = typeof message.msg?.text === 'string' ? message.msg.text : ''
    if (/^<img\s+class="emoticon"[^>]*?>$/.test(text)) {
        return 'emoticon'
    }
    const match = text.match(/^\s*<p>\s*((?:\p{Extended_Pictographic}️?){1,3})\s*<\/p>\s*$/u)
    return match ? [...match[1]!.matchAll(/\p{Extended_Pictographic}/gu)].length as 1 | 2 | 3 : 0
}
