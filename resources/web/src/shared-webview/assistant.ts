/**
 * App 原生 AI 助手（见 resources/app/docs/ai-assistant/plan.md、bridge.md「AI 助手」assistant.*）
 * - 状态沿用网页的 useAiAgent（和 AI 助手私聊里的分段、事件流、Socket 对账、历史），这里只做转换与转发
 * - 模型就是私聊的模型（useAssistantModelStore），切换即保存，发送不带模型
 * - 打开时记下所在页面：上下文标签（发送时带 page_context）与欢迎页建议的场景；从原生会话页、任务页打开时由原生给出当前会话 / 任务，从二级网页页面打开时给出它的地址（按它的路由，不看主页面）
 * - 从应用页打开时，开着期间 AI 的页面操作不读主页面（setNativeAppPage，最后打开的那个为准）
 * - 原生全局浮动按钮该不该显示（已登录、AI 应用可见、没在 ai 插件里关掉）和红点（和 AI 助手的私聊有未读）：assistant.floatVisible 取值（显示还没定时等定下来），变化时推同名事件
 * - 变化合并 100ms 推一次 assistant.update，只带变了的轮次（原生页盖着时 WebView 不绘制，不能按帧合并）
 */
import {computed, effectScope, watch, type ComputedRef, type EffectScope} from 'vue'
import {useAiAgent, type AiChatMessage, type AiFeedback, type AiTurn} from '@/ai/agent'
import {composeInput} from '@/ai/compose'
import {floatButtonVisible} from '@/ai/float-visible'
import {isAiMode} from '@/ai/ai-mode'
import {useAssistantModelStore} from '@/ai/assistant-models'
import {setNativeAppPage} from '@/ai/operation/context'
import {appPageContext, dialogContext, pageContextLabel, pageContextOf, pageContextPayload, pageContextType, routeContext, taskContext, type PageContext} from '@/ai/page-context'
import {isActiveStatus, partsText, type AiMessageStatus, type CardPart} from '@/ai/protocol'
import {quotaText} from '@/ai/quota'
import {formatReplyTime, formatSessionTime} from '@/ai/time'
import {promptSceneOf, routeScene, welcomePrompts, type PromptScene} from '@/ai/welcome-prompts'
import {post} from '@/api/client'
import {isAssistantDialog} from '@/dialog/rules'
import {useDialogStore} from '@/dialog/store'
import {router} from '@/app/router'
import {userUrlRoute} from '@/app/user-url'
import {$L, languageName} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {useSystemStore} from '@/system/settings'
import {appLanguage, useUserStore} from '@/user/store'
import {composeImages} from './ai-compose'
import {runCardAction} from './ai-cards'
import {createBatch, loadCardTasks, partsBody, partsTaskIds, type AiBody} from './dialog-ai'
import {invalidParams} from './dialog-session'
import {shellEmit} from './shell'

const LIVE_INTERVAL = 100

interface NativeTurn {
    key: string
    last: boolean
    user: {id: number, text: string, images: string[]} | null
    assistant: {
        id: number
        status: string
        body: AiBody
        /** 复制用的纯文本 */
        text: string
        model: string
        time: string
        feedback: AiFeedback
    } | null
}

interface Session {
    scope: EffectScope
    context: PageContext | null
    /** 从应用页打开时的应用入口 */
    appWindow: string
    /** 轮次 key → 上次推送的签名 */
    signs: Map<string, string>
    state: string
    timer: ReturnType<typeof setTimeout> | undefined
    flushedAt: number
}

const sessions = new Map<string, Session>()
/** 卡片里已取过的任务 */
const requestedTasks = new Set<number>()

/** 服务端的消息状态 → 原生消息体的状态 */
function nativeStatus(status: AiMessageStatus): string {
    return status === 'pending' || status === 'streaming' ? 'running' : status
}

function toNativeTurn(turn: AiTurn, userId: number): NativeTurn {
    const {user, assistant} = turn
    const models = useAssistantModelStore()
    let reply: NativeTurn['assistant'] = null
    if (assistant) {
        const status = nativeStatus(assistant.status)
        const {body, text} = partsBody(assistant.parts, status, true, userId, assistant.error)
        const quota = isActiveStatus(assistant.status) ? '' : quotaText(assistant.quota_left, assistant.created_at)
        if (quota && body.kind === 'ai') {
            body.quota = quota
        }
        reply = {
            id: assistant.id,
            status,
            body,
            text,
            model: assistant.model ? models.labelOf(assistant.model) : '',
            time: formatReplyTime(assistant.created_at),
            feedback: assistant.feedback || '',
        }
    }
    const question = user
        ? {id: user.id, text: composeInput(user) || partsText(user.parts), images: user.parts.flatMap(part => part.type === 'image' && part.url ? [part.url] : [])}
        : null
    return {
        key: turn.key,
        last: turn.isLast,
        user: question,
        assistant: reply,
    }
}

/** 推送的状态（轮次之外）：分段、加载中、能否加载更早的、是否在生成、历史里有没有未读（看过的分段会记为已读，剩下的在别的分段） */
function stateOf() {
    const agent = useAiAgent()
    return {
        sessionId: agent.thread?.id ?? 0,
        historyUnread: (useDialogStore().find(agent.dialogId)?.unread ?? 0) > 0,
        loading: agent.threadLoading,
        hasMore: agent.hasMore,
        loadingMore: agent.loadingMore,
        busy: !!agent.activeMessage,
    }
}

function snapshot() {
    const userId = useUserStore().userId
    return {state: stateOf(), turns: useAiAgent().turns.map(turn => toNativeTurn(turn, userId))}
}

/** 任务卡片里的任务取一次最新数据，取回后经监听再推送 */
function requestTasks() {
    loadCardTasks(useAiAgent().messages.flatMap(message => message.role === 'assistant' ? partsTaskIds(message.parts) : []), requestedTasks)
}

/** 与上次推送比对，有变化时推 {..., keys, upsert}：keys 为全部轮次（从早到晚），upsert 为变了的 */
function flush(session: string, entry: Session, data: ReturnType<typeof snapshot>) {
    entry.flushedAt = Date.now()
    const upsert: NativeTurn[] = []
    const seen = new Set<string>()
    for (const turn of data.turns) {
        const sign = JSON.stringify(turn)
        seen.add(turn.key)
        if (entry.signs.get(turn.key) !== sign) {
            entry.signs.set(turn.key, sign)
            upsert.push(turn)
        }
    }
    let removed = false
    for (const key of [...entry.signs.keys()]) {
        if (!seen.has(key)) {
            entry.signs.delete(key)
            removed = true
        }
    }
    const state = JSON.stringify(data.state)
    if (!removed && upsert.length === 0 && state === entry.state) {
        return
    }
    entry.state = state
    shellEmit('assistant.update', {session, ...data.state, keys: data.turns.map(turn => turn.key), upsert})
}

function schedule(session: string, entry: Session) {
    if (entry.timer !== undefined) {
        return
    }
    const wait = Math.max(0, LIVE_INTERVAL - (Date.now() - entry.flushedAt))
    entry.timer = setTimeout(() => {
        entry.timer = undefined
        if (sessions.get(session) === entry) {
            requestTasks()
            flush(session, entry, snapshot())
        }
    }, wait)
}

function requireEntry(session: unknown): Session {
    const entry = sessions.get(String(session))
    if (!entry) {
        invalidParams()
    }
    return entry
}

function findMessage(id: unknown): AiChatMessage {
    const message = useAiAgent().messages.find(item => item.id === Number(id))
    if (!message) {
        invalidParams()
    }
    return message
}

/** 等私聊定下来（打开时还在取当前分段）；取不到时为 0 */
function settledDialogId(): Promise<number> {
    const agent = useAiAgent()
    if (agent.dialogId || !agent.threadLoading) {
        return Promise.resolve(agent.dialogId)
    }
    return new Promise(resolve => {
        const stop = watch(() => [agent.dialogId, agent.threadLoading] as const, ([id, loading]) => {
            if (id || !loading) {
                stop()
                resolve(id)
            }
        })
    })
}

/** 可选模型与当前选择（私聊的模型） */
async function models() {
    const store = useAssistantModelStore()
    await store.load(await settledDialogId())
    const mode = store.modePicker
    return {
        groups: store.groups.map(group => ({label: group.label, options: group.options.map(option => ({id: option.id, label: option.label}))})),
        current: store.selectedId,
        mode: mode ? {current: mode.current, options: mode.options} : undefined,
    }
}

/** 切换模型（保存到私聊） */
async function selectModel({session, model}: {session: string, model: unknown}) {
    requireEntry(session)
    const store = useAssistantModelStore()
    if (!store.options.some(option => option.id === model)) {
        invalidParams()
    }
    if (!await store.select(String(model))) {
        throw new Error($L('切换失败'))
    }
    return true
}

/** 切换权限模式（保存到私聊） */
async function selectMode({session, mode}: {session: string, mode: unknown}) {
    requireEntry(session)
    const store = useAssistantModelStore()
    if (!isAiMode(mode) || !store.modePicker?.options.includes(mode)) {
        invalidParams()
    }
    if (!await store.selectMode(mode)) {
        throw new Error($L('切换失败'))
    }
    return true
}

/** 打开时所在页面：原生会话页、任务页给了当前对象时用它，应用页按应用入口，二级网页页面按它的地址，否则按网页当前页面 */
function openedPage(dialogId: number, taskId: number, appWindow: string, url: string): {context: PageContext | null, scene: PromptScene} {
    if (dialogId > 0) {
        return {context: dialogContext(dialogId), scene: 'singleDialog'}
    }
    if (taskId > 0) {
        return {context: taskContext(taskId), scene: 'singleTask'}
    }
    if (appWindow) {
        return {context: appPageContext(appWindow), scene: 'default'}
    }
    if (url) {
        const path = userUrlRoute(url)
        if (path === null) {
            return {context: null, scene: 'default'}
        }
        const page = router.resolve(path)
        return {context: routeContext(page), scene: routeScene(page)}
    }
    const route = router.currentRoute.value
    return {context: pageContextOf(route), scene: promptSceneOf(route)}
}

/**
 * 打开：进入当前分段（2 小时内），带 sessionId 时打开那个历史分段；dialogId / taskId 为原生页的当前会话 / 任务，appWindow 为应用页的应用入口，url 为二级网页页面的地址；返回首屏
 * {language, context: {label, type} | null, prompts: [{text, icon}], 状态与轮次（同 assistant.update，upsert 为全部）}
 */
function open({session, sessionId, dialogId, taskId, appWindow, url}: {session: string, sessionId?: unknown, dialogId?: unknown, taskId?: unknown, appWindow?: unknown, url?: unknown}) {
    const name = String(session ?? '')
    if (!name || sessions.has(name)) {
        invalidParams()
    }
    const app = typeof appWindow === 'string' ? appWindow : ''
    const {context, scene} = openedPage(Number(dialogId) || 0, Number(taskId) || 0, app, typeof url === 'string' ? url : '')
    const agent = useAiAgent()
    agent.open('chat', '', '', Number(sessionId) > 0 ? Number(sessionId) : 0)
    const entry: Session = {scope: effectScope(true), context, appWindow: app, signs: new Map(), state: '', timer: undefined, flushedAt: 0}
    sessions.set(name, entry)
    syncNativeAppPage()
    requestTasks()
    const data = snapshot()
    data.turns.forEach(turn => entry.signs.set(turn.key, JSON.stringify(turn)))
    entry.state = JSON.stringify(data.state)
    entry.flushedAt = Date.now()
    entry.scope.run(() => watch(snapshot, () => schedule(name, entry)))
    return {
        language: appLanguage(),
        context: context ? {label: pageContextLabel(context), type: pageContextType(context)} : null,
        prompts: welcomePrompts(scene).map(({text, iconName}) => ({text, icon: iconName})),
        ...data.state,
        keys: data.turns.map(turn => turn.key),
        upsert: data.turns,
    }
}

function close({session}: {session: string}) {
    const entry = sessions.get(String(session))
    if (!entry) {
        return true
    }
    sessions.delete(String(session))
    syncNativeAppPage()
    clearTimeout(entry.timer)
    entry.scope.stop()
    return true
}

/** 页面操作按最后打开的助手所在的应用页（没在应用页上打开时为空） */
function syncNativeAppPage() {
    setNativeAppPage([...sessions.values()].at(-1)?.appWindow ?? '')
}

/** 发送：text 可空（只带图片）；context 为带上打开时的页面上下文 */
async function send({session, text, images, context}: {session: string, text?: unknown, images?: unknown, context?: unknown}) {
    const entry = requireEntry(session)
    const input = String(text ?? '').trim()
    const paths = composeImages(images)
    const agent = useAiAgent()
    if ((!input && !paths.length) || agent.activeMessage) {
        invalidParams()
    }
    await useAssistantModelStore().saved()
    await agent.send({
        text: input,
        images: paths.length ? paths : undefined,
        locale: languageName,
        page_context: context && entry.context ? pageContextPayload(entry.context) : undefined,
    })
    return true
}

/** 重新生成最后一轮；text 有值时为改了问题再发 */
async function regenerate({session, messageId, text}: {session: string, messageId: unknown, text?: unknown}) {
    requireEntry(session)
    const message = findMessage(messageId)
    const edited = text === undefined ? undefined : String(text).trim()
    if (edited === '') {
        invalidParams()
    }
    await useAssistantModelStore().saved()
    await useAiAgent().regenerate({message_id: message.id, locale: languageName, text: edited})
    return true
}

function cardPart(messageId: unknown, cardId: unknown): CardPart | null {
    const part = findMessage(messageId).parts.find(item => item.type === 'card' && item.id === cardId)
    return part?.type === 'card' ? part : null
}

function submitCard(messageId: number, cardId: string, action: string, extra: Record<string, unknown> = {}) {
    return post('assistant/card/action', {dialog_msg_id: messageId, card_id: cardId, action, ...extra})
}

let floatVisible: ComputedRef<boolean | null> | null = null

/**
 * 原生浮动按钮该显示：已登录、AI 应用可见、用户没关掉（首次取用时建，要等 Pinia 装好）
 * null 为还没定：系统设置（没取到时按隐藏 AI）或偏好还在读；这时不告诉原生，免得网页重新加载时原生按钮先藏后现
 */
function floatVisibleRef(): ComputedRef<boolean | null> {
    if (!floatVisible) {
        const preference = floatButtonVisible()
        floatVisible = computed(() => {
            if (useUserStore().userId <= 0) {
                return false
            }
            if (!useSystemStore().loaded || preference.value === null) {
                return null
            }
            return useMicroAppStore().assistantVisible && preference.value
        })
    }
    return floatVisible
}

/** 定下来的值（还没定就等） */
function settledFloatVisible(): Promise<boolean> {
    const visible = floatVisibleRef()
    if (visible.value !== null) {
        return Promise.resolve(visible.value)
    }
    return new Promise(resolve => {
        const stop = watch(visible, value => {
            if (value !== null) {
                stop()
                resolve(value)
            }
        })
    })
}

/** 浮动按钮的红点：和 AI 助手的私聊有未读（同网页浮动按钮） */
function floatUnread(): boolean {
    return (useDialogStore().dialogs.find(isAssistantDialog)?.unread ?? 0) > 0
}

/** 推送浮动按钮显示、红点的变化 */
export function watchFloatVisible(): void {
    watch([floatVisibleRef(), floatUnread], ([visible, unread]) => {
        if (visible !== null) {
            shellEmit('assistant.floatVisible', {visible, unread})
        }
    })
}

export function assistantHandlers() {
    return {
        'assistant.floatVisible': async () => ({visible: await settledFloatVisible(), unread: floatUnread()}),
        'assistant.open': open,
        'assistant.close': close,
        'assistant.models': models,
        'assistant.selectModel': selectModel,
        'assistant.selectMode': selectMode,
        'assistant.send': send,
        'assistant.regenerate': regenerate,
        'assistant.stop': async ({session}: {session: string}) => {
            requireEntry(session)
            await useAiAgent().stop()
            return true
        },
        'assistant.resume': async ({session, messageId, confirmId, approved}: {session: string, messageId: unknown, confirmId: unknown, approved: unknown}) => {
            requireEntry(session)
            await useAiAgent().resume(findMessage(messageId).id, String(confirmId ?? ''), !!approved)
            return true
        },
        'assistant.cardAction': async ({session, messageId, cardId, action}: {session: string, messageId: unknown, cardId: unknown, action: unknown}) => {
            requireEntry(session)
            await submitCard(findMessage(messageId).id, String(cardId ?? ''), String(action ?? ''))
            return true
        },
        'assistant.cardRun': async ({session, messageId, cardId, action, ...params}: {session: string, messageId: unknown, cardId: unknown, action: unknown, text?: unknown, confirmed?: unknown}) => {
            requireEntry(session)
            const id = findMessage(messageId).id
            return runCardAction(cardPart(id, cardId), String(action ?? ''), params, (name, extra) => submitCard(id, String(cardId), name, extra))
        },
        'assistant.batchCreate': async ({session, messageId, cardId, rows}: {session: string, messageId: unknown, cardId: unknown, rows: unknown}) => {
            requireEntry(session)
            const id = findMessage(messageId).id
            return createBatch(cardPart(id, cardId), rows, created => submitCard(id, String(cardId), 'batch_create', {created}))
        },
        /** value 为 like / dislike / ''（取消）；reason 为没帮助的原因 */
        'assistant.feedback': async ({session, messageId, value, reason}: {session: string, messageId: unknown, value: unknown, reason?: unknown}) => {
            requireEntry(session)
            const feedback = String(value ?? '') as AiFeedback
            if (!['like', 'dislike', ''].includes(feedback)) {
                invalidParams()
            }
            await useAiAgent().feedback(findMessage(messageId), feedback, String(reason ?? ''))
            return true
        },
        'assistant.loadMore': async ({session}: {session: string}) => {
            requireEntry(session)
            await useAiAgent().loadMore()
            return true
        },
        'assistant.newSession': ({session}: {session: string}) => {
            requireEntry(session)
            useAiAgent().newSession()
            return true
        },
        /** 最近 50 个分段：[{id, title, time, unread, current}] */
        'assistant.history': async ({session}: {session: string}) => {
            requireEntry(session)
            const agent = useAiAgent()
            await agent.fetchHistory()
            return agent.historyList.map(item => ({
                id: item.id,
                title: item.title || $L('新会话'),
                time: formatSessionTime(item.last_at || item.created_at),
                unread: item.unread,
                current: item.id === agent.thread?.id,
            }))
        },
        'assistant.load': async ({session, sessionId}: {session: string, sessionId: unknown}) => {
            requireEntry(session)
            await useAiAgent().loadThread(Number(sessionId))
            return true
        },
        /** 删除一个分段（连同私聊里的消息）；all 为清空全部 */
        'assistant.delete': async ({session, sessionId, all}: {session: string, sessionId?: unknown, all?: unknown}) => {
            requireEntry(session)
            const id = all ? 0 : Number(sessionId)
            if (!all && !(id > 0)) {
                invalidParams()
            }
            await useAiAgent().deleteSession(id)
            return true
        },
    }
}
