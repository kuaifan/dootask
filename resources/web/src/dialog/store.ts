/**
 * 会话列表
 * - 存 IndexedDB 的 cacheDialogs（与旧版同一个键），首屏先显示缓存
 * - dialog/lists 增量拉取，每页 20 条、最多自动翻 5 页，服务端返回已删除的 ID 时本地一并删除；
 *   第 1 页拉完后批量拉各会话的最新消息；全部拉完后补拉超期的未读、待办会话（每小时一次）
 * - 基础数据拉取时刷新（登录、重连、窗口回到前台），消息页激活时也会刷新；同时只跑一个
 * - 合并规则见 rules.ts 的 mergeDialog
 * - 写入和删除同步到其他窗口（Electron，见 app/window-sync.ts）
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {get} from '@/api/client'
import {incremental, resetIncremental} from '@/api/incremental'
import {onBasicData} from '@/app/basic-data'
import {onCacheRead} from '@/app/cache'
import {putRecords, removeRecords, windowSync} from '@/app/window-sync'
import {idbGet, idbSaveLater, idbSet, idbWhenSaved} from '@/storage/idb'
import {serverNow} from '@/system/server-time'
import {useSystemStore} from '@/system/settings'
import {useUserStore} from '@/user/store'
import {useMessageStore} from './messages'
import {isAiBotDialog, mergeDialog} from './rules'
import type {Dialog, DialogMessage, DialogPatch} from './types'

interface DialogPage {
    data: Dialog[]
    total: number
    current_page: number
    next_page_url?: string | null
    deleted_id?: number[]
}

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheDialogs: Dialog[]
        /** 上次补拉超期会话的时间（YYYY-MM-DD HH） */
        dialogBeyond: string
    }
}

const PAGE_SIZE = 20
const MAX_PAGES = 5

/** 消息分类对应会话窗口的类型标签栏 */
const MESSAGE_FLAGS: Partial<Record<string, 'has_tag' | 'has_todo' | 'has_image' | 'has_file'>> = {
    tag: 'has_tag',
    todo: 'has_todo',
    image: 'has_image',
    file: 'has_file',
}

export const useDialogStore = defineStore('dialog', () => {
    const dialogs = ref<Dialog[]>([])
    /** 正在拉取（超过 2 秒才算，用来显示"更新中..."） */
    const loading = ref(0)
    let running: Promise<void> | null = null

    /** 当前端可见的会话（App 隐藏 AI 时不含 AI 机器人单聊） */
    const visible = computed(() => {
        const hidden = useSystemStore().appAiHidden
        return hidden ? dialogs.value.filter(dialog => !isAiBotDialog(dialog)) : dialogs.value
    })

    function persist() {
        idbSaveLater('cacheDialogs', dialogs.value, 600)
    }

    const remote = windowSync('dialog', {
        put(list: Dialog[]) {
            putRecords(dialogs, list)
            persist()
        },
        remove(ids: number[]) {
            removeRecords(dialogs, ids)
            persist()
        },
    })

    function find(id: number): Dialog | undefined {
        return dialogs.value.find(dialog => dialog.id === id)
    }

    /** 和某人的单聊 */
    function findUser(userid: number): Dialog | undefined {
        return dialogs.value.find(dialog => dialog.type === 'user' && dialog.dialog_user?.userid === userid)
    }

    function save(data: DialogPatch | DialogPatch[]) {
        const {isRead} = useMessageStore()
        const changed: Dialog[] = []
        for (const patch of Array.isArray(data) ? data : [data]) {
            const id = Number(patch.id)
            const index = dialogs.value.findIndex(dialog => dialog.id === id)
            const merged = mergeDialog(index > -1 ? dialogs.value[index]! : {id, type: 'group'}, {...patch, id}, isRead)
            if (index > -1) {
                dialogs.value[index] = merged
            } else {
                dialogs.value.push(merged)
            }
            changed.push(merged)
        }
        persist()
        remote.put(changed)
    }

    function forget(ids: number[]) {
        const messages = useMessageStore()
        ids.forEach(id => messages.forgetDialog(id))
        dialogs.value = dialogs.value.filter(dialog => !ids.includes(dialog.id))
        persist()
        remote.remove(ids)
    }

    async function fetchPages(): Promise<void> {
        if (dialogs.value.length === 0) {
            resetIncremental('dialogs')
        }
        const sync = incremental('dialogs', {}, 'cacheDialogs')
        for (let page = 1; page <= MAX_PAGES; page++) {
            if (!useUserStore().userId) {
                return
            }
            const {data} = await get<DialogPage>('dialog/lists', {...sync.query, page, pagesize: PAGE_SIZE})
            save(data.data)
            forget(sync.save(data))
            if (page === 1) {
                useMessageStore().loadLatest(data.data.map(({id}) => id)).catch(error => console.warn('[dialog]', error))
            }
            if (!data.next_page_url) {
                break
            }
        }
        await loadBeyond()
    }

    /** 拉会话列表；已经在拉时等那一次 */
    function load(): Promise<void> {
        if (!useUserStore().userId) {
            dialogs.value = []
            return Promise.resolve()
        }
        if (running) {
            return running
        }
        const slow = setTimeout(() => loading.value++, 2000)
        running = fetchPages().finally(() => {
            clearTimeout(slow)
            loading.value = Math.max(0, loading.value - 1)
            running = null
        })
        return running
    }

    /** 列表之外的超期未读、待办会话：每小时补拉一次 */
    async function loadBeyond(): Promise<void> {
        const hour = serverNow().format('YYYY-MM-DD HH')
        if (await idbGet('dialogBeyond') === hour) {
            return
        }
        const oldest = (match: (dialog: Dialog) => boolean) => dialogs.value
            .filter(dialog => dialog.id > 0 && dialog.last_at && match(dialog))
            .reduce<string | null>((min, {last_at}) => !min || last_at! < min ? last_at! : min, null)
        const now = Math.floor(Date.now() / 1000)
        const {data} = await get<Dialog[]>('dialog/beyond', {
            unread_at: oldest(dialog => (dialog.unread ?? 0) > 0) ?? now,
            todo_at: oldest(dialog => (dialog.todo_num ?? 0) > 0) ?? now,
        })
        save(data)
        if (data.length > 0) {
            await idbWhenSaved('cacheDialogs')
        }
        await idbSet('dialogBeyond', hour)
    }

    /** 拉一个会话；spinner：超过多少毫秒显示加载 */
    async function loadOne(id: number, spinner?: number): Promise<Dialog> {
        const {data} = await get<Dialog>('dialog/one', {dialog_id: id}, {spinner})
        save(data)
        return find(id) ?? data
    }

    /** 发送 / 收到消息后更新最后消息；本地没有这个会话时补拉 */
    function updateLastMsg(message: DialogMessage) {
        if (!find(message.dialog_id)) {
            loadOne(message.dialog_id).catch(error => console.warn('[dialog]', error))
            return
        }
        const patch: DialogPatch = {
            id: message.dialog_id,
            last_msg: message,
            last_at: message.created_at || serverNow().format('YYYY-MM-DD HH:mm:ss'),
        }
        const flag = MESSAGE_FLAGS[message.mtype ?? '']
        if (flag) {
            patch[flag] = true
        }
        if (message.link) {
            patch.has_link = true
        }
        save(patch)
    }

    /**
     * 项目 / 任务数据变了：同步对应群聊的名称和群信息里已有的字段
     */
    function syncGroup(groupType: 'project' | 'task', id: number, data: Record<string, unknown>) {
        const patches: DialogPatch[] = []
        for (const dialog of dialogs.value) {
            const info = dialog.group_info
            if (dialog.type !== 'group' || dialog.group_type !== groupType || info?.id !== id || dialog.dialog_delete === 1) {
                continue
            }
            const changed = Object.keys(info).filter(key => data[key] !== undefined && data[key] !== info[key])
            const name = typeof data['name'] === 'string' && data['name'] !== dialog.name ? data['name'] : undefined
            if (changed.length > 0 || name !== undefined) {
                patches.push({
                    id: dialog.id,
                    ...(name !== undefined ? {name} : {}),
                    group_info: {...info, ...Object.fromEntries(changed.map(key => [key, data[key]]))},
                })
            }
        }
        if (patches.length > 0) {
            save(patches)
        }
    }

    /** 调一个返回会话数据的接口并保存，返回服务端提示 */
    async function update(path: string, data: Record<string, unknown>): Promise<string> {
        const result = await get<Dialog>(path, data)
        save(result.data)
        return result.msg
    }

    /** 置顶 / 取消置顶 */
    const top = (id: number) => update('dialog/top', {dialog_id: id})

    /** 免打扰 / 允许通知 */
    const silence = (id: number, on: boolean) => update('dialog/msg/silence', {dialog_id: id, type: on ? 'set' : 'cancel'})

    /** 不显示该会话 */
    const hide = (id: number) => update('dialog/hide', {dialog_id: id})

    /** 会话背景色，空为默认 */
    const color = (id: number, value: string) => update('dialog/msg/color', {dialog_id: id, color: value})

    /** 标记已读 / 未读；afterMsgId：只标记这条及之后的消息已读 */
    async function mark(id: number, type: 'read' | 'unread', afterMsgId?: number): Promise<void> {
        const {data} = await get<Dialog>('dialog/msg/mark', {dialog_id: id, type, after_msg_id: afterMsgId}, {spinner: 600})
        if (afterMsgId !== undefined) {
            const readAt = serverNow().format('YYYY-MM-DD HH:mm:ss')
            useMessageStore().messages
                .filter(item => item.dialog_id === id && item.id >= afterMsgId && !item.read_at)
                .forEach(item => {
                    item.read_at = readAt
                })
        }
        save(data)
    }

    async function restore(): Promise<void> {
        dialogs.value = await idbGet('cacheDialogs') ?? []
    }

    return {
        dialogs, visible, loading,
        find, findUser, save, forget, load, loadOne, updateLastMsg, syncGroup,
        top, silence, hide, color, mark, restore,
    }
})

onCacheRead(() => useDialogStore().restore(), 'dialog')
onBasicData(() => Promise.all([useDialogStore().load(), useMessageStore().loadTodos()]))
