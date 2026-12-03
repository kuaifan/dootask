/**
 * 会话的实时推送（type=dialog，按 mode 分）
 * - add / chat：新消息（chat 是没加入、但打开着任务会话的人收到的）。本地还没有时被回复消息的回复数、任务消息数加一；
 *   add 且是别人发的，会话未读数加一（@我 的提及数也加一），并弹新消息通知。之后存消息，add 还更新会话最后消息
 * - update / readed：消息变化、已读数变化，只更新本地已有的消息（还没到的每 500ms 再找，最多 5 次）；带了 todo 时重拉会话待办
 * - delete：删除本地消息，用推送里的最后消息覆盖会话的；要更新未读时先拉一次未读数；
 *   会话有待办时重拉待办（服务端删消息时连带删了待办）
 * - groupAdd / groupJoin / groupRestore：拉一次会话；groupUpdate：本地有这个会话时更新；groupExit / groupDelete：本地移除（打开中的随之关闭）
 * - updateTopMsg：本地有这个会话时更新置顶消息，有置顶时拉一次置顶内容
 * 发送方自己的这条连接收不到 add 推送，发送成功后由发送方自己存消息
 */
import {get} from '@/api/client'
import {onSocket} from '@/realtime/socket'
import {serverNow} from '@/system/server-time'
import {useTaskStore} from '@/task/store'
import {useUserStore} from '@/user/store'
import {useMessageStore} from './messages'
import {notifyMessage, type PushedMessage} from './notify'
import {useDialogStore} from './store'
import type {DialogMessage, DialogPatch} from './types'

type NewMessage = DialogMessage & PushedMessage & {
    /** @我 了 */
    mention?: number
    user_at?: string
    user_ms?: number
}

interface DialogPushes {
    add: {data: NewMessage, silence?: number}
    chat: {data: NewMessage}
    update: {data: Partial<DialogMessage> & {id: number}}
    readed: {data: {id: number, read?: number, percentage?: number}}
    delete: {data: {id: number, dialog_id: number, last_msg?: DialogMessage | null, update_read?: number}}
    groupAdd: {data: {id: number}}
    groupJoin: {data: {id: number}}
    groupRestore: {data: {id: number}}
    groupUpdate: {data: DialogPatch}
    groupExit: {data: {id: number}}
    groupDelete: {data: {id: number}}
    updateTopMsg: {data: {dialog_id: number, top_msg_id: number, top_userid: number}}
}

export type DialogPush = {[K in keyof DialogPushes]: {mode: K} & DialogPushes[K]}[keyof DialogPushes]

declare module '@/realtime/socket' {
    interface SocketMessages {
        dialog: DialogPush
    }
}

const UPDATE_RETRY = 5
const UPDATE_RETRY_DELAY = 500

function receive(data: NewMessage, mode: 'add' | 'chat', silence: boolean) {
    const messages = useMessageStore()
    const dialogs = useDialogStore()
    if (!messages.find(data.id)) {
        const replied = data.reply_id ? messages.find(data.reply_id) : undefined
        if (replied) {
            replied.reply_num = (replied.reply_num ?? 0) + 1
        }
        useTaskStore().increaseMsgNum(data.dialog_id)
        if (mode === 'add') {
            const dialog = dialogs.find(data.dialog_id)
            if (dialog && data.userid !== useUserStore().userId) {
                dialogs.save({
                    id: dialog.id,
                    unread: (dialog.unread ?? 0) + 1,
                    mention: (dialog.mention ?? 0) + (data.mention ? 1 : 0),
                    user_at: data.user_at,
                    user_ms: data.user_ms,
                })
            }
            notifyMessage(data, silence)
        }
    }
    messages.save(data)
    if (mode === 'add') {
        dialogs.updateLastMsg(data)
    }
}

function update(data: Partial<DialogMessage> & {id: number}, count = 0) {
    const messages = useMessageStore()
    const message = messages.find(data.id)
    if (!message) {
        if (count < UPDATE_RETRY) {
            setTimeout(() => update(data, count + 1), UPDATE_RETRY_DELAY)
        }
        return
    }
    messages.save({...message, ...data})
    if ('todo' in data) {
        messages.loadTodos(message.dialog_id).catch(error => console.warn('[dialog]', error))
    }
}

async function remove({id, dialog_id: dialogId, last_msg: lastMsg, update_read: updateRead}: DialogPushes['delete']['data']) {
    const messages = useMessageStore()
    messages.forget([id])
    const dialogs = useDialogStore()
    const dialog = dialogs.find(dialogId)
    if (!dialog) {
        return
    }
    if (dialog.todo_num) {
        messages.loadTodos(dialogId).catch(error => console.warn('[dialog]', error))
    }
    const patch: DialogPatch = {
        id: dialogId,
        last_msg: lastMsg ?? null,
        last_at: lastMsg?.created_at || serverNow().format('YYYY-MM-DD HH:mm:ss'),
        last_force: true,
    }
    if (updateRead) {
        try {
            const {data} = await get<DialogPatch>('dialog/msg/unread', {dialog_id: dialogId})
            Object.assign(patch, data)
        } catch (error) {
            console.warn('[dialog]', error)
        }
    }
    dialogs.save(patch)
}

export function handleDialogPush(push: DialogPush): void {
    const dialogs = useDialogStore()
    switch (push.mode) {
        case 'add':
            receive(push.data, 'add', !!push.silence)
            break
        case 'chat':
            receive(push.data, 'chat', false)
            break
        case 'update':
        case 'readed':
            update(push.data)
            break
        case 'delete':
            void remove(push.data)
            break
        case 'groupAdd':
        case 'groupJoin':
        case 'groupRestore':
            dialogs.loadOne(push.data.id).catch(error => console.warn('[dialog]', error))
            break
        case 'groupUpdate':
            if (dialogs.find(push.data.id)) {
                dialogs.save(push.data)
            }
            break
        case 'groupExit':
        case 'groupDelete':
            dialogs.forget([push.data.id])
            break
        case 'updateTopMsg': {
            const {dialog_id: id, top_msg_id: topMsgId, top_userid: topUserid} = push.data
            if (!dialogs.find(id)) {
                break
            }
            dialogs.save({id, top_msg_id: topMsgId, top_userid: topUserid})
            if (topMsgId > 0) {
                useMessageStore().loadTop(id).catch(error => console.warn('[dialog]', error))
            }
            break
        }
    }
}

onSocket('dialog', handleDialogPush)
