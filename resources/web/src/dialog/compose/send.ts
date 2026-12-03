/**
 * 发送接龙 / 投票消息：成功后存消息、更新会话最后消息；旧服务端没有这两个接口时报 System error，提示升级服务器
 */
import {ApiError, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {useMessageStore} from '../messages'
import {useDialogStore} from '../store'
import type {DialogMessage} from '../types'

type ComposeUrl = 'dialog/msg/wordchain' | 'dialog/msg/vote'

/** 提交并存下返回的消息（App 原生会话页直接用，出错抛出） */
export async function postCompose(url: ComposeUrl, data: Record<string, unknown>): Promise<DialogMessage[]> {
    const {data: message} = await post<DialogMessage | DialogMessage[]>(url, data)
    const list = Array.isArray(message) ? message : [message]
    useMessageStore().save(list)
    const last = list.at(-1)
    if (last) {
        useDialogStore().updateLastMsg(last)
    }
    return list
}

/** 发送成功返回 true */
export async function sendCompose(url: ComposeUrl, data: Record<string, unknown>): Promise<boolean> {
    try {
        await postCompose(url, data)
        return true
    } catch (error) {
        if (error instanceof ApiError && error.message.includes('System error')) {
            void dialog.info({title: $L('版本过低'), content: $L('服务器版本过低，请升级服务器。')})
        } else {
            alertApiError(error)
        }
        return false
    }
}
