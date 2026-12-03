/**
 * 转发（网页确认弹窗、App 原生转发共用）
 * - 一条消息走 msg_id，多条走 msg_ids；合并转发为一条聊天记录卡片（不带原发送者选项）
 * - 发出的消息存进本地并更新各会话最后一条
 * - 转发对象里的 AI 机器人可先开启新会话：逐个建新会话，清掉与它单聊的本地消息
 */
import {post} from '@/api/client'
import {useMessageStore} from '../messages'
import {useDialogStore} from '../store'
import type {DialogMessage} from '../types'

export interface ForwardRequest {
    ids: number[]
    merge: boolean
    dialogids: number[]
    userids: number[]
    showSource: boolean
    message: string
}

/** 给这些 AI 机器人开启新会话（出错时抛出，后面的不再开） */
export async function startAiSessions(userids: readonly number[]): Promise<void> {
    const messages = useMessageStore()
    for (const userid of userids) {
        const {data} = await post<{dialog_id: number}>('dialog/session/create', {userid})
        messages.forgetDialog(data.dialog_id)
    }
}

/** 转发，返回服务端的提示 */
export async function forwardMessages({ids, merge, dialogids, userids, showSource, message}: ForwardRequest): Promise<string> {
    const {data, msg} = await post<{msgs?: DialogMessage[]}>(merge ? 'dialog/msg/mergeforward' : 'dialog/msg/forward', {
        dialogids,
        userids,
        show_source: showSource ? 1 : 0,
        leave_message: message,
        ...ids.length > 1 ? {msg_ids: ids} : {msg_id: ids[0]},
    })
    const sent = data.msgs ?? []
    useMessageStore().save(sent)
    const dialogs = useDialogStore()
    sent.forEach(item => dialogs.updateLastMsg(item))
    return msg
}
