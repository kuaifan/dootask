/**
 * 本地消息缓存，以及会话的待办、置顶消息
 * - 消息存 IndexedDB 的 dialogMsgs（与旧版同一个键），打开会话先显示缓存；待办、置顶只在内存
 * - 本地已读的消息，服务端数据不覆盖 read_at
 * - 收到不在打开的会话里、别人发的未读消息时，更新会话的 unread_one；是会话最后一条时同步更新 last_msg
 * - 删除消息时同步减少被回复消息的回复数，删除对应待办和置顶；正在播放的语音停止
 * - 内存回收：消息超过 5000 条且打开过的会话超过 500 个时，只保留最近 500 个会话的消息（打开中的除外）；
 *   关闭会话时只保留该会话最新 30 条（回收只在本窗口）
 * - 消息、待办、置顶的写入和删除同步到其他窗口（Electron，见 app/window-sync.ts）
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {get, post} from '@/api/client'
import {onCacheRead} from '@/app/cache'
import {putRecords, removeRecords, windowSync} from '@/app/window-sync'
import {idbGet, idbSaveLater} from '@/storage/idb'
import {dayjs} from '@/utils/dayjs'
import {useUserStore} from '@/user/store'
import {useDialogStore} from './store'
import type {MessageData} from './message-desc'
import {playingRecord, stopRecord} from './record-player'
import type {DialogMessage} from './types'
import {viewingDialogIds} from './viewing'

/** 会话待办：msg_id 是要办的那条消息 */
export interface DialogTodo {
    id: number
    dialog_id: number
    msg_id: number
    done_at?: string | null
    /** 要办的那条消息（摘要用） */
    msg_data?: MessageData | null
    [key: string]: unknown
}

declare module '@/storage/idb' {
    interface IdbSchema {
        dialogMsgs: DialogMessage[]
    }
}

/** 关闭会话时保留的消息数，也是拉最新消息的条数 */
export const MESSAGE_KEEP = 30
const RECYCLE_MESSAGES = 5000
const RECYCLE_RETAIN = 500
const LATEST_BATCH = 5

export const useMessageStore = defineStore('dialogMessages', () => {
    const messages = ref<DialogMessage[]>([])
    const todos = ref<DialogTodo[]>([])
    /** 各会话的置顶消息（每个会话最多一条） */
    const tops = ref<DialogMessage[]>([])
    /** 打开过的会话，最近的在最后（内存回收用） */
    let history: number[] = []

    function persist() {
        idbSaveLater('dialogMsgs', messages.value, 600)
    }

    const remote = windowSync('dialogMessages', {
        put(list: DialogMessage[]) {
            putRecords(messages, list.map(item => ({...item, read_at: find(item.id)?.read_at || item.read_at})))
            persist()
        },
        remove(ids: number[]) {
            removeRecords(messages, ids)
            removeRecords(todos, ids, item => item.msg_id)
            removeRecords(tops, ids)
            persist()
        },
        removeDialog(dialogId: number) {
            messages.value = messages.value.filter(item => item.dialog_id !== dialogId)
            persist()
        },
        putTodos(list: DialogTodo[]) {
            putRecords(todos, list)
        },
        replaceTodos(dialogId: number, list: DialogTodo[]) {
            todos.value = [...todos.value.filter(item => item.dialog_id !== dialogId), ...list]
        },
        putTop(top: DialogMessage) {
            putRecords(tops, [top], item => item.dialog_id)
        },
    })

    function find(id: number): DialogMessage | undefined {
        return messages.value.find(item => item.id === id)
    }

    function isRead(id: number): boolean {
        return !!find(id)?.read_at
    }

    /** 某会话本地最新一条消息的 ID */
    function latestId(dialogId: number): number {
        return messages.value.reduce((max, item) => item.dialog_id === dialogId && item.id > max ? item.id : max, 0)
    }

    function saveOne(data: DialogMessage): DialogMessage {
        const index = messages.value.findIndex(({id}) => id === data.id)
        let message = data
        if (index > -1) {
            const original = messages.value[index]!
            message = {...original, ...data, read_at: original.read_at || data.read_at}
            messages.value[index] = message
        } else {
            messages.value.push(message)
        }
        const dialogs = useDialogStore()
        const dialog = dialogs.find(message.dialog_id)
        if (!dialog) {
            return message
        }
        const patch: {id: number, unread_one?: number, last_msg?: DialogMessage} = {id: dialog.id}
        if (!message.read_at && message.userid !== useUserStore().userId && !viewingDialogIds.value.includes(dialog.id)) {
            patch.unread_one = dialog.unread_one ? Math.min(dialog.unread_one, message.id) : message.id
        }
        if (dialog.last_msg?.id === message.id) {
            patch.last_msg = {...dialog.last_msg, ...message}
        }
        if (Object.keys(patch).length > 1) {
            dialogs.save(patch)
        }
        return message
    }

    function save(data: DialogMessage | DialogMessage[]) {
        const saved = (Array.isArray(data) ? data : [data]).map(saveOne)
        persist()
        remote.put(saved)
    }

    function forget(ids: number[]) {
        const repliedList: DialogMessage[] = []
        for (const id of ids) {
            const message = find(id)
            if (!message) {
                continue
            }
            const replied = message.reply_id ? find(message.reply_id) : undefined
            if (replied) {
                replied.reply_num = Math.max(0, (replied.reply_num ?? 0) - 1)
                repliedList.push(replied)
            }
            if (playingRecord.value && message.msg?.path === playingRecord.value) {
                stopRecord()
            }
            messages.value = messages.value.filter(item => item !== message)
        }
        todos.value = todos.value.filter(item => !ids.includes(item.msg_id))
        tops.value = tops.value.filter(item => !ids.includes(item.id))
        persist()
        remote.remove(ids)
        if (repliedList.length > 0) {
            remote.put(repliedList)
        }
    }

    /** 删掉某会话的全部本地消息（会话被删除、清理本地缓存） */
    function forgetDialog(dialogId: number) {
        messages.value = messages.value.filter(item => item.dialog_id !== dialogId)
        persist()
        remote.removeDialog(dialogId)
    }

    /**
     * 拉到某会话最新的一页后，清掉本地早于这页、又不在这页里的旧消息（可能已被删除）
     * since 是服务端这次返回的时间（秒），之后才到的消息保留
     */
    function prunePage(dialogId: number, page: readonly DialogMessage[], since: number) {
        const keep = new Set(page.map(({id}) => id))
        messages.value = messages.value.filter(item => item.dialog_id !== dialogId || keep.has(item.id) || dayjs(item.created_at).unix() >= since)
        persist()
    }

    /** 打开会话时记下，消息太多时回收最久没打开的会话的消息 */
    function enter(dialogId: number) {
        history = [...history.filter(id => id !== dialogId), dialogId]
        if (messages.value.length <= RECYCLE_MESSAGES || history.length <= RECYCLE_RETAIN) {
            return
        }
        const keep: number[] = []
        const drop: number[] = []
        for (const id of [...history].reverse()) {
            (keep.length < RECYCLE_RETAIN || viewingDialogIds.value.includes(id) ? keep : drop).push(id)
        }
        history = keep.reverse()
        if (drop.length > 0) {
            messages.value = messages.value.filter(item => !drop.includes(item.dialog_id))
            persist()
        }
    }

    /** 关闭会话时只保留最新的若干条 */
    function leave(dialogId: number) {
        const list = messages.value.filter(item => item.dialog_id === dialogId)
        if (list.length <= MESSAGE_KEEP) {
            return
        }
        const drop = new Set(list.sort((a, b) => b.id - a.id).slice(MESSAGE_KEEP).map(({id}) => id))
        messages.value = messages.value.filter(item => !drop.has(item.id))
        persist()
    }

    /** 批量拉各会话本地最新一条之后的消息（每批 5 个会话，每会话最多 30 条） */
    async function loadLatest(dialogIds: number[]): Promise<void> {
        for (let i = 0; i < dialogIds.length; i += LATEST_BATCH) {
            if (!useUserStore().userId) {
                return
            }
            const batch = dialogIds.slice(i, i + LATEST_BATCH)
            const {data} = await post<{data: DialogMessage[]}>('dialog/msg/latest', {
                dialogs: batch.map(id => ({id, latest_id: latestId(id)})),
                take: MESSAGE_KEEP,
            })
            save(data.data)
        }
    }

    function saveTodos(list: DialogTodo[]) {
        const saved = list.map(item => {
            const index = todos.value.findIndex(({id}) => id === item.id)
            if (index === -1) {
                todos.value.push(item)
                return item
            }
            const merged = {...todos.value[index], ...item}
            todos.value[index] = merged
            return merged
        })
        remote.putTodos(saved)
    }

    /** 替换某会话的待办 */
    function replaceTodos(dialogId: number, list: DialogTodo[]) {
        todos.value = [...todos.value.filter(item => item.dialog_id !== dialogId), ...list]
        remote.replaceTodos(dialogId, list)
    }

    /** 拉待办；dialogId 为 0 时拉全部会话的待办 */
    async function loadTodos(dialogId = 0): Promise<void> {
        const {data} = await get<DialogTodo[]>('dialog/todo', {dialog_id: dialogId})
        const list = Array.isArray(data) ? data : []
        if (dialogId > 0) {
            useDialogStore().save({id: dialogId, todo_num: list.length})
            replaceTodos(dialogId, list)
        } else {
            saveTodos(list)
        }
    }

    function saveTop(top: DialogMessage) {
        tops.value = [...tops.value.filter(item => item.dialog_id !== top.dialog_id), top]
        remote.putTop(top)
    }

    async function loadTop(dialogId: number): Promise<void> {
        const {data} = await get<DialogMessage | null>('dialog/msg/topinfo', {dialog_id: dialogId})
        if (data && typeof data === 'object' && 'id' in data) {
            saveTop(data)
        }
    }

    async function restore(): Promise<void> {
        messages.value = await idbGet('dialogMsgs') ?? []
        todos.value = []
        tops.value = []
        history = []
    }

    return {
        messages, todos, tops,
        find, isRead, latestId, save, forget, forgetDialog, prunePage, enter, leave, loadLatest,
        saveTodos, replaceTodos, loadTodos, saveTop, loadTop, restore,
    }
})

onCacheRead(() => useMessageStore().restore(), 'dialog')
