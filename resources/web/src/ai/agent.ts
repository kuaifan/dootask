/**
 * AI 助手（DooTask Agent）会话状态
 * - 场景：chat 浮窗对话 / compose 嵌入式生成（scope + scopeRef 定位归属对象，如汇报 ID）
 *   - chat 的会话就是和 AI 助手私聊里的分段（assistant/chat/*），消息 ID 是私聊消息 ID；回复和私聊里一样由 AI 助手接，模型按私聊记住
 *   - compose 的会话在 ai_conversations（assistant/conversation/*、send、regenerate）
 * - 当前会话（thread）、消息（按"问题 + 回复"分组）、浮窗的历史分段
 * - 回复的事件流按帧合并写回 message.parts；结束、失效后以服务端结果对账（300ms 内合并）
 * - WebSocket aiAssistant：chat（私聊分段里的消息变化，含私聊那边发的）、sessionDelete（分段被删）、message（生成类回复变化）
 * - 浮窗看着分段时（viewing）把分段记为已读，私聊未读和浮动按钮红点跟着消
 * - 同一个工厂建两个互相独立的实例：useAiAgent（浮窗 / 弹窗）、useAiSearch（搜索回答）
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {ApiError, get, post} from '@/api/client'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {onSocket} from '@/realtime/socket'
import {toast} from '@/ui/toast'
import {isActiveStatus, type AiMessageStatus, type AiPart} from './protocol'
import {watchRun} from './run-watcher'

export type AiKind = 'chat' | 'compose'
export type AiFeedback = 'like' | 'dislike' | ''

/** 当前会话：chat 为私聊分段，compose 为生成类会话 */
export interface AiThread {
    id: number
    title: string
    created_at: string | null
}

/** 浮窗的历史分段 */
export interface AiSession extends AiThread {
    last_at: string | null
    unread: number
}

/** 服务端的消息（chat 带 session_id，compose 带 conversation_id） */
export interface AiMessageData {
    id: number
    session_id?: number
    conversation_id?: number
    role: 'user' | 'assistant'
    parts: AiPart[]
    status: AiMessageStatus
    model: string | null
    error: string | null
    feedback: AiFeedback | null
    /** 今天还能找 AI 助手几次（浮窗对话；有上限且快用完时才有） */
    quota_left?: number | null
    created_at: string | null
}

/** 本地消息：多了应用中、反馈中 */
export interface AiChatMessage extends AiMessageData {
    applyLoading: boolean
    feedbackLoading: boolean
}

export interface AiRun {
    id: string
    stream_token: string
    events_url: string
}

/** 一轮：问题 + 回复（翻页时第一轮可能只有回复） */
export interface AiTurn {
    key: string
    user: AiChatMessage | null
    assistant: AiChatMessage | null
    isLast: boolean
}

/** 打开 / 拉取消息的结果：chat 给 session（和私聊 dialog_id），compose 给 conversation */
interface ThreadData {
    dialog_id?: number
    session?: AiThread | null
    conversation?: AiThread | null
    messages?: AiMessageData[]
    has_more?: boolean
    run?: AiRun | null
}

interface SentData {
    session?: AiThread
    conversation?: AiThread
    user_message: AiMessageData
    message: AiMessageData
    run: AiRun | null
}

export interface AiPageContextPayload {
    items: {type: string, id: string | number, title: string}[]
}

/** 浮窗发问：模型按私聊记住，不用传 */
export interface AiChatSendData {
    text: string
    images?: string[]
    locale: string
    page_context?: AiPageContextPayload
}

/** 生成类发送 */
export interface AiComposeSendData {
    model_type: string
    model_name: string
    text: string
    images?: string[]
    locale: string
    system?: string
}

/** 重新生成（text 有值时先改问题）；生成类还要带模型和场景指令 */
export interface AiRegenerateData {
    /** 回复 ID（生成类也可以是问题 ID） */
    message_id: number
    locale: string
    text?: string
    model_type?: string
    model_name?: string
    system?: string
}

declare module '@/realtime/socket' {
    interface SocketMessages {
        aiAssistant: {action: string, data?: AiMessageData | {id: number}}
    }
}

/** 两种场景的接口和参数名 */
const API = {
    chat: {
        open: 'assistant/chat/open',
        messages: 'assistant/chat/messages',
        send: 'assistant/chat/send',
        regenerate: 'assistant/chat/regenerate',
        thread: 'session_id',
        message: 'dialog_msg_id',
        push: 'chat',
    },
    compose: {
        open: 'assistant/conversation/open',
        messages: 'assistant/conversation/messages',
        send: 'assistant/send',
        regenerate: 'assistant/regenerate',
        thread: 'conversation_id',
        message: 'message_id',
        push: 'message',
    },
} as const

function threadOf(data: ThreadData | SentData): AiThread | null {
    return data.session ?? data.conversation ?? null
}

function threadIdOf(message: AiMessageData): number {
    return message.session_id ?? message.conversation_id ?? 0
}

function decorate(message: AiMessageData): AiChatMessage {
    return {...message, parts: Array.isArray(message.parts) ? message.parts : [], applyLoading: false, feedbackLoading: false}
}

function toastError(error: unknown, fallback: string): void {
    if (error instanceof ApiError) {
        if (!error.handled) {
            toast.error(error.message || fallback)
        }
        return
    }
    toast.error(fallback)
}

/** 按"问题 + 回复"分组 */
export function groupTurns(messages: readonly AiChatMessage[]): AiTurn[] {
    const turns: AiTurn[] = []
    for (const message of messages) {
        const last = turns.at(-1)
        if (message.role === 'user') {
            turns.push({key: `u${message.id}`, user: message, assistant: null, isLast: false})
        } else if (last && !last.assistant) {
            last.assistant = message
        } else {
            turns.push({key: `a${message.id}`, user: null, assistant: message, isLast: false})
        }
    }
    const last = turns.at(-1)
    if (last) {
        last.isLast = true
    }
    return turns
}

function createAiAgentStore(name: string) {
    return defineStore(name, () => {
        const kind = ref<AiKind>('chat')
        const scope = ref('')
        const scopeRef = ref('')
        const contextKey = ref('')
        const thread = ref<AiThread | null>(null)
        const messages = ref<AiChatMessage[]>([])
        const hasMore = ref(false)
        const loadingMore = ref(false)
        const threadLoading = ref(false)
        const historyList = ref<AiSession[]>([])
        const historyLoading = ref(false)
        /** 浮窗：和 AI 助手的私聊 */
        const dialogId = ref(0)
        /** 浮窗正看着当前分段（窗口打开、不在后台） */
        const viewing = ref(false)

        /** 事件流订阅：消息 ID → 关闭函数（非响应式） */
        const streams = new Map<number, {close: () => void}>()
        let syncTimer: ReturnType<typeof setTimeout> | undefined
        let readTimer: ReturnType<typeof setTimeout> | undefined

        const api = computed(() => API[kind.value])

        const turns = computed(() => groupTurns(messages.value))
        const activeMessage = computed(() => messages.value.findLast(message => message.role === 'assistant' && isActiveStatus(message.status)) ?? null)

        function find(id: number): AiChatMessage | undefined {
            return messages.value.find(message => message.id === id)
        }

        function patch(id: number, fields: Partial<AiChatMessage>): void {
            const message = find(id)
            if (message) {
                Object.assign(message, fields)
            }
        }

        function upsert(message: AiMessageData): void {
            const current = find(message.id)
            if (!current) {
                messages.value.push(decorate(message))
                return
            }
            Object.assign(current, message, {parts: Array.isArray(message.parts) ? message.parts : current.parts})
        }

        function closeStream(id: number): void {
            streams.get(id)?.close()
            streams.delete(id)
        }

        function closeAllStreams(): void {
            for (const id of [...streams.keys()]) {
                closeStream(id)
            }
        }

        function reset(): void {
            closeAllStreams()
            thread.value = null
            messages.value = []
            hasMore.value = false
        }

        function setContext(nextKind: AiKind, nextScope: string, nextRef: string): void {
            kind.value = nextKind
            scope.value = nextScope
            scopeRef.value = nextRef
            contextKey.value = `${nextKind}|${nextScope}|${nextRef}`
        }

        /**
         * 切换场景并打开会话：指定了 threadId 就打开那个历史会话；
         * 否则场景变了、生成类没有归属对象、或者是浮窗（每次打开都按"2 小时内续上"重新挑分段）时重新打开
         */
        function open(nextKind: AiKind, nextScope: string, nextRef: string, threadId = 0): void {
            const reopen = nextKind === 'chat' || `${nextKind}|${nextScope}|${nextRef}` !== contextKey.value || (!!nextScope && !nextRef)
            setContext(nextKind, nextScope, nextRef)
            if (threadId) {
                reset()
                void loadThread(threadId)
            } else if (reopen) {
                void openThread()
            }
        }

        /** 打开当前场景的会话（浮窗：2 小时内有活动的分段；生成类：按归属对象恢复）；失败按新会话处理 */
        async function openThread(): Promise<void> {
            const key = contextKey.value
            reset()
            if (kind.value === 'compose' && !scopeRef.value) {
                return
            }
            threadLoading.value = true
            try {
                const {data} = await get<ThreadData>(api.value.open, kind.value === 'chat' ? {} : {scope: scope.value, scope_ref: scopeRef.value})
                if (key === contextKey.value && messages.value.length === 0) {
                    applyThread(data)
                }
            } catch {
                // 打开失败不挡输入
            } finally {
                threadLoading.value = false
            }
        }

        function fetchMessages(threadId: number, beforeId = 0) {
            return get<ThreadData>(api.value.messages, {[api.value.thread]: threadId, ...beforeId ? {before_id: beforeId} : {}})
        }

        /** 切换到历史会话（浮窗的分段、AI 搜索的会话） */
        async function loadThread(threadId: number): Promise<void> {
            if (thread.value?.id === threadId) {
                return
            }
            reset()
            threadLoading.value = true
            try {
                const {data} = await fetchMessages(threadId)
                applyThread(data)
            } catch (error) {
                toastError(error, $L('加载失败'))
            } finally {
                threadLoading.value = false
            }
        }

        /** 重新拉取当前会话（事件流结束、失效或其他端变更时对账），300ms 内合并 */
        function sync(): void {
            clearTimeout(syncTimer)
            syncTimer = setTimeout(async () => {
                const threadId = thread.value?.id
                if (!threadId) {
                    return
                }
                try {
                    const {data} = await fetchMessages(threadId)
                    if (thread.value?.id === threadId) {
                        applyThread(data)
                    }
                } catch {
                    // 下次对账再说
                }
            }, 300)
        }

        /** 加载更早的消息 */
        async function loadMore(): Promise<void> {
            const first = messages.value[0]
            if (!thread.value || loadingMore.value || !first) {
                return
            }
            loadingMore.value = true
            try {
                const {data} = await fetchMessages(thread.value.id, first.id)
                messages.value.unshift(...(data.messages ?? []).map(decorate))
                hasMore.value = !!data.has_more
            } catch (error) {
                toastError(error, $L('加载失败'))
            } finally {
                loadingMore.value = false
            }
        }

        /** 浮窗看着分段：记为已读（300ms 内合并） */
        function markRead(): void {
            if (kind.value !== 'chat' || !viewing.value || !thread.value) {
                return
            }
            clearTimeout(readTimer)
            readTimer = setTimeout(() => {
                const sessionId = thread.value?.id
                if (kind.value === 'chat' && viewing.value && sessionId) {
                    post('assistant/chat/read', {session_id: sessionId}).catch(() => {
                        // 下次看时再记
                    })
                }
            }, 300)
        }

        function setViewing(value: boolean): void {
            viewing.value = value
            markRead()
        }

        function applyThread(data: ThreadData): void {
            if (data.dialog_id) {
                dialogId.value = data.dialog_id
            }
            const next = threadOf(data)
            if (!next) {
                return
            }
            const previous = new Map(messages.value.map(message => [message.id, message]))
            const list = (data.messages ?? []).map(message => {
                // 正在订阅的消息保留本地（事件流更新）的内容
                const local = previous.get(message.id)
                return local && streams.has(message.id) && isActiveStatus(message.status) ? local : decorate(message)
            })
            thread.value = next
            messages.value = list
            hasMore.value = !!data.has_more
            for (const id of [...streams.keys()]) {
                if (!list.some(message => message.id === id && isActiveStatus(message.status))) {
                    closeStream(id)
                }
            }
            const active = activeMessage.value
            if (active && data.run && !streams.has(active.id)) {
                subscribe(active.id, data.run)
            }
            markRead()
        }

        /** 新会话：保持当前场景，清空消息，下次发送时创建 */
        function newSession(): void {
            reset()
        }

        function applySent(result: SentData): void {
            thread.value = threadOf(result)
            upsert(result.user_message)
            upsert(result.message)
            if (result.run) {
                subscribe(result.message.id, result.run)
            }
        }

        /** 发送并订阅回复（没有当前会话时服务端新建）；失败抛出接口错误 */
        async function send(data: AiChatSendData | AiComposeSendData): Promise<void> {
            const {data: result} = await post<SentData>(api.value.send, {
                ...data,
                ...kind.value === 'compose' ? {scope: scope.value, scope_ref: scopeRef.value} : {},
                ...thread.value ? {[api.value.thread]: thread.value.id} : {},
            })
            applySent(result)
        }

        /** 重新生成 / 编辑问题后重发：截掉该问题之后的消息；失败抛出接口错误 */
        async function regenerate({message_id: messageId, ...data}: AiRegenerateData): Promise<void> {
            const {data: result} = await post<SentData>(api.value.regenerate, {[kind.value === 'chat' ? 'msg_id' : 'message_id']: messageId, ...data})
            const userId = result.user_message.id
            for (const message of messages.value) {
                if (message.id > userId) {
                    closeStream(message.id)
                }
            }
            messages.value = messages.value.filter(message => message.id <= userId)
            applySent(result)
        }

        async function stop(): Promise<void> {
            const message = activeMessage.value
            if (message) {
                await post('assistant/cancel', {[api.value.message]: message.id})
            }
        }

        /** 处理操作确认；确认后没在订阅就重新接上事件流；失败对账后抛出 */
        async function resume(messageId: number, confirmId: string, approved: boolean): Promise<void> {
            try {
                await post('assistant/resume', {[api.value.message]: messageId, confirm_id: confirmId, approved: approved ? 1 : 0})
                if (!streams.has(messageId)) {
                    const {data} = await get<AiRun | null>('assistant/run/stream', {[api.value.message]: messageId})
                    if (data) {
                        subscribe(messageId, data)
                    }
                }
            } catch (error) {
                sync()
                throw error
            }
        }

        /** 👍 / 👎（再点已选项传空串取消）；先本地更新，失败回滚 */
        async function feedback(message: AiChatMessage, value: AiFeedback, reason = ''): Promise<void> {
            if (message.feedbackLoading) {
                return
            }
            const prev = message.feedback
            patch(message.id, {feedback: value, feedbackLoading: true})
            try {
                await post('assistant/message/feedback', {[api.value.message]: message.id, feedback: value, reason})
            } catch (error) {
                patch(message.id, {feedback: prev})
                toastError(error, $L('反馈失败，请重试'))
            } finally {
                patch(message.id, {feedbackLoading: false})
            }
        }

        /** 浮窗的历史分段（最近 50 个） */
        async function fetchHistory(): Promise<void> {
            historyLoading.value = true
            try {
                const {data} = await get<{data?: AiSession[]}>('assistant/chat/sessions', {page: 1, pagesize: 50})
                historyList.value = data.data ?? []
            } catch {
                // 保留原列表
            } finally {
                historyLoading.value = false
            }
        }

        /** 分段没了（本端或其他端删的）：移出列表，正看着的换成新会话；0 表示全部 */
        function removeSession(sessionId: number): void {
            historyList.value = sessionId ? historyList.value.filter(item => item.id !== sessionId) : []
            if (!sessionId || thread.value?.id === sessionId) {
                newSession()
            }
        }

        /** 删除分段（私聊里的消息一起没了）；0 表示全部 */
        async function deleteSession(sessionId: number): Promise<void> {
            try {
                await post('assistant/chat/delete', sessionId ? {session_id: sessionId} : {all: 1})
                removeSession(sessionId)
            } catch (error) {
                toastError(error, $L('删除失败'))
            }
        }

        /** 订阅回复的事件流（从头回放，得到完整 parts） */
        function subscribe(messageId: number, run: AiRun): void {
            if (!run?.events_url) {
                return
            }
            closeStream(messageId)
            const sub = watchRun({
                url: apiUrl(`../${run.events_url.replace(/^\//, '')}`),
                onParts: parts => patch(messageId, {parts}),
                onPhase: phase => patch(messageId, {status: phase === 'running' ? 'streaming' : phase}),
                onDone: result => {
                    if (streams.get(messageId) === sub) {
                        streams.delete(messageId)
                    }
                    if (result.outcome === 'success') {
                        patch(messageId, {status: 'done'})
                    } else if (result.outcome === 'cancelled') {
                        patch(messageId, {status: 'cancelled'})
                    } else if (result.outcome === 'error' && result.error) {
                        patch(messageId, {status: 'error', error: result.error})
                    }
                    // 以服务端结果为准（用量、标题、最终 parts）
                    sync()
                },
            })
            streams.set(messageId, sub)
        }

        /** 服务端推送：消息变化（含其他端、私聊那边发起的消息、卡片动作）、分段被删 */
        onSocket('aiAssistant', ({action, data}) => {
            if (!data) {
                return
            }
            if (action === 'sessionDelete') {
                if (kind.value === 'chat') {
                    removeSession(data.id)
                }
                return
            }
            if (action !== api.value.push || !('role' in data) || !thread.value || threadIdOf(data) !== thread.value.id) {
                return
            }
            markRead()
            if (!find(data.id)) {
                sync()
                return
            }
            if (streams.has(data.id) && isActiveStatus(data.status)) {
                return // 事件流更实时
            }
            closeStream(data.id)
            upsert(data)
            if (data.status === 'done') {
                sync()
            }
        })

        return {
            kind, scope, scopeRef, contextKey, dialogId, thread, messages, hasMore, loadingMore, threadLoading, historyList, historyLoading, viewing,
            turns, activeMessage,
            open, loadThread, loadMore, newSession, send, regenerate, stop, resume, feedback, patch, setViewing,
            fetchHistory, deleteSession, closeAllStreams,
        }
    })
}

export const useAiAgent = createAiAgentStore('aiAgent')
export const useAiSearch = createAiAgentStore('aiSearch')
