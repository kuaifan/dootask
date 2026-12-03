/**
 * 群组操作（会话右上角菜单）
 * - 退出群组：dialog/group/deluser（不传 userids 即自己退出）
 * - 解散群组：dialog/group/disband
 * 成功后本地移除会话（打开中的会话随之关闭）
 * - 创建群组：dialog/group/add（avatar 为服务端路径），成功后存会话
 */
import {get, post} from '@/api/client'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {useDialogStore} from './store'
import type {Dialog} from './types'

export async function createGroup(userids: number[], name: string, avatar: string): Promise<{dialog: Dialog, msg: string}> {
    const {data, msg} = await post<Dialog>('dialog/group/add', {avatar, userids, chat_name: name})
    useDialogStore().save(data)
    return {dialog: data, msg}
}

/** 退出（exit）或解散（disband）群组，成功后本地移除会话 */
export async function leaveGroup(dialogId: number, type: 'exit' | 'disband'): Promise<string> {
    const url = type === 'exit' ? 'dialog/group/deluser' : 'dialog/group/disband'
    const {msg} = await get(url, {dialog_id: dialogId})
    useDialogStore().forget([dialogId])
    return msg
}

export function confirmExitGroup(target: Dialog): void {
    dialog.confirm({
        content: $L('你确定要退出群组吗？'),
        okType: 'danger',
        onOk: () => leaveGroup(target.id, 'exit'),
    })
}

export function confirmDisbandGroup(target: Dialog): void {
    dialog.confirm({
        content: $L('你确定要解散【(*)】群组吗？', target.name ?? ''),
        okType: 'danger',
        okText: $L('解散'),
        onOk: () => leaveGroup(target.id, 'disband'),
    })
}
