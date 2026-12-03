/**
 * 消息操作的结果（标注、设待办、完成待办）："原消息更新 + 可能新增的系统消息"
 * - add 可能是单条、数组（设待办时取消和设置各发一条）或空数组（没有新增）
 */
import {useMessageStore} from './messages'
import {useDialogStore} from './store'
import type {DialogMessage} from './types'

export interface MessageChange {
    update?: DialogMessage | null
    add?: DialogMessage | DialogMessage[] | null
}

/** 保存原消息的更新，追加新增的系统消息并把最后一条设为会话最后消息 */
export function applyMessageChange({update, add}: MessageChange): void {
    const messages = useMessageStore()
    if (update) {
        messages.save(update)
    }
    const added = [add ?? []].flat()
    const last = added.at(-1)
    if (last) {
        messages.save(added)
        useDialogStore().updateLastMsg(last)
    }
}
