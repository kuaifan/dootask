/**
 * 消息已读上报
 * - 看到别人发的未读消息时先在本地标已读；是会话的第一条未读或 @我 的消息时同步更新会话
 * - 全局停顿 50ms 后批量调 dialog/msg/read（每批最多 100 条，剩下的接着发）
 * - 成功：带了会话 ID 的消息，把该会话此 ID 之后的消息都标已读（服务端也是这么处理的；AI 私聊只标同一分段的），并更新会话的未读数
 * - 失败：回滚本地已读，留到下次一起发
 * - 红点消息（dot）点击后调 dialog/msg/dot 消除
 */
import {get, post} from '@/api/client'
import {formatDateTime} from '@/api/dates'
import {useUserStore} from '@/user/store'
import {useMessageStore} from './messages'
import {useDialogStore} from './store'
import type {DialogMessage, DialogPatch} from './types'

const FLUSH_DELAY = 50
const BATCH_SIZE = 100

/** 消息 ID → 会话 ID（0 表示只标这一条） */
let pending = new Map<number, number>()
let timer: ReturnType<typeof setTimeout> | undefined

const now = () => formatDateTime(new Date())

/** 标记已读（自己发的、已读的不处理） */
export function markRead(message: DialogMessage): void {
    if (message.userid === useUserStore().userId || message.read_at) {
        return
    }
    message.read_at = now()
    let dialogId = 0
    const dialogs = useDialogStore()
    const dialog = dialogs.find(message.dialog_id)
    if (dialog) {
        const patch: DialogPatch = {id: dialog.id}
        if (dialog.unread_one === message.id) {
            patch.unread_one = 0
        }
        if (dialog.mention_ids?.includes(message.id)) {
            patch.mention_ids = dialog.mention_ids.filter(id => id !== message.id)
        }
        if (Object.keys(patch).length > 1) {
            dialogs.save(patch)
            dialogId = dialog.id
        }
    }
    pending.set(message.id, pending.get(message.id) || dialogId)
    clearTimeout(timer)
    timer = setTimeout(flush, FLUSH_DELAY)
}

async function flush() {
    if (pending.size === 0 || !useUserStore().userId) {
        return
    }
    const entries = [...pending].slice(0, BATCH_SIZE)
    pending = new Map([...pending].slice(BATCH_SIZE))
    const messages = useMessageStore()
    try {
        const {data} = await post<DialogPatch[]>('dialog/msg/read', {id: Object.fromEntries(entries)})
        const time = now()
        for (const [id, dialogId] of entries) {
            if (dialogId > 0) {
                const sessionId = messages.find(id)?.session_id ?? 0
                messages.messages
                    .filter(item => item.dialog_id === dialogId && item.id >= id && !item.read_at && (item.session_id ?? 0) === sessionId)
                    .forEach(item => item.read_at = time)
            }
        }
        useDialogStore().save(data)
    } catch (error) {
        console.warn('[dialog]', error)
        for (const [id, dialogId] of entries) {
            const message = messages.find(id)
            if (message) {
                message.read_at = null
            }
            pending.set(id, dialogId)
        }
    }
    if (pending.size > 0) {
        timer = setTimeout(flush, FLUSH_DELAY)
    }
}

/** 消除消息的红点 */
export async function clearDot(message: DialogMessage): Promise<void> {
    if (!message.dot) {
        return
    }
    message.dot = 0
    try {
        await get('dialog/msg/dot', {id: message.id})
    } catch (error) {
        console.warn('[dialog]', error)
    }
}
