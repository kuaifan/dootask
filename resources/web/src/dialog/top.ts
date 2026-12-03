/**
 * 置顶消息：dialog/msg/top 切换置顶（已置顶的那条再提交就是取消）
 * - 更新会话的 top_msg_id / top_userid；置顶时把这条消息存进置顶缓存
 * - 产生的系统消息（"某人 置顶了…"）追加到消息列表并更新会话最后消息
 */
import {get} from '@/api/client'
import {useMessageStore} from './messages'
import {useDialogStore} from './store'
import type {DialogMessage} from './types'

interface TopResult {
    add?: DialogMessage | null
    update?: {dialog_id: number, top_msg_id: number, top_userid: number}
}

/** 切换置顶，返回服务端的提示（置顶成功 / 取消成功） */
export async function toggleTop(message: DialogMessage): Promise<string> {
    const {data, msg} = await get<TopResult>('dialog/msg/top', {msg_id: message.id})
    const dialogs = useDialogStore()
    const messages = useMessageStore()
    const topId = data.update?.top_msg_id ?? 0
    dialogs.save({id: message.dialog_id, top_msg_id: topId, top_userid: data.update?.top_userid ?? 0})
    if (topId) {
        messages.saveTop(messages.find(topId) ?? message)
    }
    if (data.add) {
        messages.save(data.add)
        dialogs.updateLastMsg(data.add)
    }
    return msg
}
