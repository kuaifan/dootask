/**
 * 消息待办（设待办弹窗、气泡底部的待办弹层、待办详情共用）
 * - 设待办 / 取消待办：dialog/msg/todo（type user + 空 userids 为取消所有人的待办），成功后重新拉该会话的待办（会话列表的待办数）
 * - 成员列表：dialog/msg/todolist
 * - 完成自己的待办：dialog/msg/done，同步会话的待办数和完成后产生的消息；会话里没有未完成的待办时重新拉一次
 * - 提醒时间：dialog/msg/todoremind（空为取消）
 */
import {get, post} from '@/api/client'
import {serverNow} from '@/system/server-time'
import {dayjs} from '@/utils/dayjs'
import {MESSAGE_SPINNER_DELAY, withMessageBusy} from './message-busy'
import {applyMessageChange, type MessageChange} from './message-change'
import {useMessageStore} from './messages'
import {useDialogStore} from './store'
import type {DialogMessage} from './types'

/** 一个成员的待办 */
export interface TodoMember {
    /** 待办 ID（不是消息 ID） */
    id: number
    userid: number
    done_at?: string | null
    remind_at?: string | null
}

export interface TodoBody {
    msg_id: number
    /** all：会话全部成员；user：userids 指定的成员 */
    type: 'all' | 'user'
    userids?: number[]
    /** 提醒时间，空为不提醒；不传时不改 */
    remind_at?: string
}

const TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss'
const MENTION_RE = /<span class="mention user" data-id="(\d+)">/g

/** 提醒时间的预设 */
export type RemindPreset = '1h' | 'tonight' | 'tomorrow'

/** 预设对应的提醒时间（服务器时区）：1 小时后、今晚 20:00（已过则明晚）、明早 9:00 */
export function presetRemindAt(preset: RemindPreset): string {
    const now = serverNow()
    switch (preset) {
        case '1h':
            return now.add(1, 'hour').second(0).format(TIME_FORMAT)
        case 'tonight': {
            const tonight = now.hour(20).minute(0).second(0)
            return (tonight.isBefore(now) ? tonight.add(1, 'day') : tonight).format(TIME_FORMAT)
        }
        case 'tomorrow':
            return now.add(1, 'day').hour(9).minute(0).second(0).format(TIME_FORMAT)
    }
}

/** 设待办时可一键勾选的人：自己、单聊对方（非机器人）、消息里 @ 到的人 */
export function todoQuickUsers(message: DialogMessage, userId: number): number[] {
    const list = new Set([userId])
    const dialog = useDialogStore().find(message.dialog_id)
    const other = dialog?.dialog_user?.userid
    if (other && !dialog.bot) {
        list.add(other)
    }
    if (message.type === 'text' && typeof message.msg?.text === 'string') {
        for (const [, id] of message.msg.text.matchAll(MENTION_RE)) {
            list.add(Number(id))
        }
    }
    return [...list]
}

/** 设待办 / 取消待办，返回服务端的提示；同一条消息处理中时返回 null */
export async function submitTodo(body: TodoBody): Promise<string | null> {
    let msg: string | null = null
    await withMessageBusy(body.msg_id, async () => {
        const result = await post<MessageChange>('dialog/msg/todo', {...body})
        applyMessageChange(result.data)
        msg = result.msg
        const dialogId = result.data.update?.dialog_id
        if (dialogId) {
            useMessageStore().loadTodos(dialogId).catch(error => console.warn('[dialog]', error))
        }
    }, MESSAGE_SPINNER_DELAY)
    return msg
}

export async function loadTodoMembers(msgId: number): Promise<TodoMember[]> {
    const {data} = await get<TodoMember[]>('dialog/msg/todolist', {msg_id: msgId})
    return Array.isArray(data) ? data : []
}

/** 完成自己的一条待办，返回完成时间 */
export async function doneTodo(dialogId: number, id: number): Promise<string> {
    const {data} = await get<MessageChange>('dialog/msg/done', {id})
    const messages = useMessageStore()
    const dialogs = useDialogStore()
    const doneAt = serverNow().format(TIME_FORMAT)
    messages.saveTodos(messages.todos.filter(item => item.id === id).map(item => ({...item, done_at: doneAt})))
    const left = messages.todos.filter(item => !item.done_at && item.dialog_id === dialogId).length
    dialogs.save({id: dialogId, todo_num: left})
    applyMessageChange(data)
    if (left === 0) {
        messages.loadTodos(dialogId).catch(error => console.warn('[dialog]', error))
    }
    return doneAt
}

/** 设置提醒时间（精确到分），value 为空时取消；返回保存后的值和服务端的提示 */
export async function setTodoRemind(msgId: number, userid: number, value: string): Promise<{remindAt: string | null, msg: string}> {
    const remindAt = value ? dayjs(value).second(0).format(TIME_FORMAT) : ''
    const {msg} = await post('dialog/msg/todoremind', {msg_id: msgId, userids: [userid], remind_at: remindAt})
    return {remindAt: remindAt || null, msg}
}
