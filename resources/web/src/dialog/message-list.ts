/**
 * 会话窗口的消息拉取
 * - dialog/msg/list 每页 25 条；同一会话 + 回复列表 + 类型同时只发一个请求（各窗口共用）
 * - 打开时拉最新一页：返回里带会话信息、待办、置顶消息时一并更新，并清掉本地早于这页、又不在这页里的旧消息
 * - 向上翻页按第一条的 prev_id，窗口不在最新处时向下按最后一条的 next_id；中间断档按画面里消息的 prev_id / next_id 补拉，
 *   补完把这个标记清掉（服务端没返回新消息时也不会反复请求）
 * - 本地临时消息（发送中、发送失败，见 sending.ts）接在最后；看全部消息或回复列表时才显示
 * - 定位到消息：先切回全部消息，等进行中的请求结束（最多重试 20 次），找不到就带 position_id 拉它附近的一页
 */
import {computed, nextTick, ref, watch, type Ref} from 'vue'
import {get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {hideSpinner, showSpinner} from '@/app/status'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useUserStore} from '@/user/store'
import {useDraftStore} from './drafts'
import {buildRows, findGaps, type Gap, type MessageType} from './message-rows'
import {useMessageStore, type DialogTodo} from './messages'
import {useSendingStore} from './sending'
import {useDialogStore} from './store'
import type {DialogMessage, DialogPatch} from './types'

interface ListData {
    list: DialogMessage[]
    /** 服务端时间（秒） */
    time: number
    dialog?: DialogPatch
    /** 跨分段定位时服务端自动切换到的新分段 ID */
    session_id?: number
    todo?: DialogTodo[]
    top?: DialogMessage | null
}

const PAGE_SIZE = 25
const LOCATE_RETRIES = 20
const LOCATE_SPINNER = 600
const POSITION_SPINNER = 2000

const inflight = new Set<string>()

export interface PageQuery extends Gap {
    dialog_id: number
    /** 回复列表的根消息 */
    msg_id?: number
    msg_type?: MessageType
    /** 拉这条消息附近的一页 */
    position_id?: number
}

function pageKey({dialog_id, msg_id = 0, msg_type = ''}: PageQuery): string {
    return `${dialog_id}-${msg_id}-${msg_type}`
}

/** 同一会话 + 回复列表 + 类型是否正在拉 */
export function isPageLoading(query: PageQuery): boolean {
    return inflight.has(pageKey(query))
}

/**
 * 拉一页存进本地（各窗口共用）：返回里带会话信息、待办、置顶消息时一并更新；
 * 拉完把作为锚点的 prev_id / next_id 清掉（服务端没返回新消息时也不会反复请求）。同一个键已经在拉时返回 null
 */
export async function fetchMessagePage(
    query: PageQuery,
    spinner?: number,
    onSessionSwitch?: (sessionId: number) => void,
): Promise<ListData | null> {
    const key = pageKey(query)
    if (!query.dialog_id || inflight.has(key)) {
        return null
    }
    inflight.add(key)
    try {
        const {data} = await get<ListData>('dialog/msg/list', {msg_id: 0, msg_type: '', ...query, pagesize: PAGE_SIZE}, {spinner})
        const messages = useMessageStore()
        if (data.session_id) {
            onSessionSwitch?.(data.session_id)
            messages.forgetDialog(query.dialog_id)
            messages.save(data.list)
            useDialogStore().save({id: query.dialog_id, session_id: data.session_id})
        } else {
            if (data.dialog) {
                messages.prunePage(query.dialog_id, data.list, data.time)
                useDialogStore().save(data.dialog)
            }
            if (Array.isArray(data.todo)) {
                messages.replaceTodos(query.dialog_id, data.todo)
            }
            if (data.top) {
                messages.saveTop(data.top)
            }
            messages.save(data.list)
        }
        const {prev_id, next_id} = query
        for (const item of messages.messages) {
            if (prev_id && item.prev_id === prev_id) {
                item.prev_id = 0
            }
            if (next_id && item.next_id === next_id) {
                item.next_id = 0
            }
        }
        return data
    } finally {
        inflight.delete(key)
    }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export function useMessageList(dialogId: () => number, msgId: () => number, type: Ref<MessageType>, sessionId: () => number = () => 0) {
    const messages = useMessageStore()
    const drafts = useDraftStore()
    const user = useUserStore()
    const sending = useSendingStore()

    const loading = ref(0)
    /** 第一页拉完了 */
    const prepared = ref(false)
    const failed = ref(false)
    /** 跨分段定位刚切换过来的 session_id，供外层 watcher 跳过“重拉最新页并滚到底部” */
    let skipSessionLoad = 0

    const loaded = computed(() => buildRows(messages.messages, drafts.withdraws, {
        dialogId: dialogId(),
        msgId: msgId(),
        type: type.value,
        userId: user.userId,
        sessionId: sessionId(),
    }))
    const rows = computed(() => type.value ? loaded.value : [...loaded.value, ...sending.list(dialogId(), msgId())])
    const olderId = computed(() => loaded.value[0]?.prev_id ?? 0)
    const newerId = computed(() => loaded.value.at(-1)?.next_id ?? 0)

    const query = (params: Gap & {position_id?: number} = {}): PageQuery => ({dialog_id: dialogId(), msg_id: msgId(), msg_type: type.value, ...params})

    /** 拉一页；同一个键已经在拉时返回 null */
    async function fetch(
        params: Gap & {position_id?: number} = {},
        spinner?: number,
        onSessionSwitch?: (sessionId: number) => void,
    ): Promise<ListData | null> {
        loading.value++
        try {
            return await fetchMessagePage(query(params), spinner, onSessionSwitch)
        } finally {
            loading.value--
        }
    }

    function consumeLocatedSession(id: number): boolean {
        if (skipSessionLoad === id) {
            skipSessionLoad = 0
            return true
        }
        return false
    }

    function quiet(promise: Promise<unknown>) {
        promise.catch(error => console.warn('[dialog]', error))
    }

    /** 拉最新一页（打开、切换类型、重连） */
    async function load(): Promise<void> {
        failed.value = false
        try {
            await fetch()
            prepared.value = true
        } catch (error) {
            failed.value = true
            console.warn('[dialog]', error)
        }
    }

    function loadOlder() {
        if (olderId.value) {
            quiet(fetch({prev_id: olderId.value}))
        }
    }

    function loadNewer() {
        if (newerId.value) {
            quiet(fetch({next_id: newerId.value}))
        }
    }

    /** 画面里的消息前后有断档时补拉 */
    function fillGaps(visibleIds: Iterable<number>) {
        const index = new Map(rows.value.map((item, i) => [item.id, i]))
        for (const id of visibleIds) {
            const i = index.get(id)
            const gap = i === undefined ? undefined : findGaps(rows.value, i)[0]
            if (gap) {
                quiet(fetch(gap))
                return
            }
        }
    }

    /**
     * 定位到消息：找到（或拉到）后调 scroll；失败时提示
     * 列表还有更早的消息时，定位的不能是第一条，否则滚过去又会触发向上翻页把它挤走
     */
    async function locate(target: number, scroll: (id: number) => void): Promise<boolean> {
        if (!target) {
            void dialog.error($L('查看失败：参数错误'))
            return false
        }
        for (let retry = 0; type.value !== '' || isPageLoading(query()); retry++) {
            type.value = ''
            if (retry === 0) {
                showSpinner(LOCATE_SPINNER)
            } else if (retry > LOCATE_RETRIES) {
                hideSpinner()
                void dialog.error($L('查看失败：请求超时'))
                return false
            }
            await sleep(Math.min(800, 200 * (retry + 1)))
        }
        hideSpinner()
        const found = () => {
            const index = rows.value.findIndex(item => item.id === target)
            return index > (olderId.value ? 0 : -1)
        }
        if (!found()) {
            try {
                await fetch({position_id: target}, POSITION_SPINNER, id => {
                    skipSessionLoad = id
                })
            } catch (error) {
                skipSessionLoad = 0
                alertApiError(error)
                return false
            }
            await nextTick()
            skipSessionLoad = 0
            if (!rows.value.some(item => item.id === target)) {
                toast.warning(sessionId() > 0 ? $L('消息不存在或所在会话已删除') : $L('消息不存在或已被删除'))
                return false
            }
        }
        scroll(target)
        return true
    }

    // 切换会话、类型时重新拉
    watch([dialogId, type], () => {
        prepared.value = false
        void load()
    }, {immediate: true})

    return {
        rows, loading, prepared, failed,
        hasOlder: computed(() => olderId.value > 0),
        hasNewer: computed(() => newerId.value > 0),
        load, loadOlder, loadNewer, fillGaps, locate, consumeLocatedSession,
    }
}
