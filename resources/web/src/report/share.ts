import {post} from '@/api/client'
import {useMessageStore} from '@/dialog/messages'
import {useDialogStore} from '@/dialog/store'
import type {DialogMessage} from '@/dialog/types'
import type {SendTargets} from '@/file/operations'

/** 把汇报分享到会话：写入消息、更新会话最后一条；返回提示语和最后一个会话（失败抛出） */
export async function shareReports(ids: number[], targets: SendTargets, leaveMessage: string): Promise<{msg: string, dialogId: number}> {
    const {data, msg} = await post<{msgs?: DialogMessage[]}>('report/share', {...targets, leave_message: leaveMessage, id: ids})
    const sent = data.msgs ?? []
    useMessageStore().save(sent)
    const dialogs = useDialogStore()
    sent.forEach(message => dialogs.updateLastMsg(message))
    return {msg, dialogId: sent.at(-1)?.dialog_id ?? 0}
}
