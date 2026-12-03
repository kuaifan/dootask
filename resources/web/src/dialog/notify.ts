/**
 * 新消息通知
 * - 实时推送收到新消息时调 notifyMessage（realtime.ts）；主框架挂载期间（useMessageNotify）才生效
 * - 不通知：静默消息、自己发的、窗口激活且正在看这个会话
 * - 连着来几条只通知最后一条（取会话名、发送人是异步的，取完时已有更新的就放弃）
 * - 标题是会话名，内容是消息摘要，群聊前面加发送人昵称；AI 助手（userid -1）没有用户资料，用消息里的昵称和默认头像
 * - 能弹系统通知（Electron、已授权的浏览器）就弹系统通知，可在通知里直接回复（Electron）；
 *   否则（App、浏览器未授权）在页面顶部弹消息横幅并振动；点击都是打开会话
 * - 通知里回复的消息自己这条连接收不到推送，成功后自己存消息、更新会话最后消息
 */
import {h, onScopeDispose} from 'vue'
import {get, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {appSend} from '@/platform/app'
import {canNotify, onNotificationClick, onNotificationReply, requestNotifyPermission, showNotification} from '@/platform/notification'
import {originUrl} from '@/platform/url'
import {windowActive} from '@/platform/window-active'
import {runCommand} from '@/shell/commands'
import {notice} from '@/ui/toast'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import UserAvatar from '@/user/UserAvatar.vue'
import {messageDesc, type MessageData} from './message-desc'
import {useMessageStore} from './messages'
import {useDialogStore} from './store'
import type {DialogMessage} from './types'
import {viewingDialogId} from './viewing'

export interface PushedMessage extends MessageData {
    id: number
    dialog_id: number
    dialog_type: 'user' | 'group'
    userid: number
}

const TAG = 'dialog'
const AI_USERID = -1

let enabled = false
let latestId = 0

async function sender(message: PushedMessage): Promise<{name: string, img: string}> {
    if (message.userid === AI_USERID) {
        const nickname = message.msg?.nickname
        return {
            name: typeof nickname === 'string' && nickname ? nickname : $L('AI 助手'),
            img: originUrl('images/avatar/default_assistant.png'),
        }
    }
    const user = await useUserBasicStore().load(message.userid)
    return {name: user?.nickname ?? '', img: user?.userimg ?? ''}
}

function openDialog(dialogId: number) {
    runCommand('dialog.open', dialogId)
}

async function deliver(message: PushedMessage) {
    const {id, dialog_id: dialogId, userid} = message
    let title: string
    let from: {name: string, img: string}
    try {
        [title, from] = await Promise.all([
            get<{name: string}>('dialog/one', {dialog_id: dialogId}).then(({data}) => data.name),
            sender(message),
        ])
    } catch {
        return
    }
    if (!enabled || latestId !== id) {
        return
    }
    let body = messageDesc(message)
    if (message.dialog_type === 'group' && from.name) {
        body = `${from.name}: ${body}`
    }
    if (canNotify()) {
        showNotification({
            title,
            body,
            icon: from.img || originUrl('images/logo.png'),
            tag: TAG,
            data: {dialog_id: dialogId},
            replyPlaceholder: $L('回复消息'),
        })
        return
    }
    notice.message({
        title,
        desc: body,
        avatar: () => h(UserAvatar, {userid, size: 40}),
        onClick: () => openDialog(dialogId),
    })
    appSend('setVibrate')
}

export function notifyMessage(message: PushedMessage, silence: boolean): void {
    if (!enabled || silence || message.userid === useUserStore().userId) {
        return
    }
    if (windowActive.value && message.dialog_id === viewingDialogId.value) {
        return
    }
    latestId = message.id
    void deliver(message)
}

/** 主框架里调用一次：开启通知、请求浏览器通知权限、处理通知的点击与回复 */
export function useMessageNotify(): void {
    enabled = true
    requestNotifyPermission($L('打开通知成功'))
    const offClick = onNotificationClick(({tag, data}) => {
        if (tag === TAG) {
            openDialog(Number(data.dialog_id))
        }
    })
    const offReply = onNotificationReply(({tag, data}, text) => {
        if (tag === TAG && text) {
            post<DialogMessage>('dialog/msg/sendtext', {dialog_id: Number(data.dialog_id), text})
                .then(({data: message}) => {
                    useMessageStore().save(message)
                    useDialogStore().updateLastMsg(message)
                })
                .catch(alertApiError)
        }
    })
    onScopeDispose(() => {
        enabled = false
        latestId = 0
        offClick()
        offReply()
    })
}
