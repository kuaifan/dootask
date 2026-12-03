/**
 * App 原生会话页的 AI 部分（协议见 bridge.md「AI 会话」）
 * - 聊天机器人的回复（msg.ai）转成原生的块时间线：过程（思考、工具）、确认、计划、正文、结果卡片
 *   - 服务端仍在进行时以事件流为准（比消息推送及时），结束后以保存的为准；实时内容存在响应式表里，会话监听读到它，变化即推送
 *   - 正文里约定格式的任务链接列表就地变成任务卡片；生成中先修补末尾没写完的 Markdown
 *   - 早期没有正文片段的回复：卡片替换正文里对应的降级内容，找不到的放末尾
 *   - 插件先发「...」占位、建好 Run 才写回 msg.ai：这段时间 AI 机器人的占位显示为进行中；超过 10 分钟仍是占位的显示为已过期
 * - 任务卡片按任务 id 各取一次最新数据，取不到的标为已不在
 * - 模型切换、新会话 / 历史会话、输入区的 AI 生成（结果经事件 ai.compose 推送）
 */
import {reactive, watch} from 'vue'
import {get, post, ApiError} from '@/api/client'
import {buildBlocks, confirmTargets} from '@/ai/blocks'
import {batchTask} from '@/ai/cards/batch-task'
import type {BatchPreviewData, CardState} from '@/ai/cards/types'
import {repairMarkdownTail, splitTaskLists, type TaskListRow} from '@/ai/markdown'
import {partsText, type AiPart, type CardPart, type ConfirmPart} from '@/ai/protocol'
import {watchRun} from '@/ai/run-watcher'
import {buildComposeSystem, emptyComposeText} from '@/ai/compose'
import {proactiveSource, proactiveToggleKey, toggleProactive} from '@/ai/proactive'
import {quotaText} from '@/ai/quota'
import {isAiMode, type AiMode} from '@/ai/ai-mode'
import {selectAiMode, selectAiModel} from '@/dialog/ai-bot'
import {aiErrorText, isAiRunActive, lastAiTurn, messageAi, questionText, type DialogAiRun} from '@/dialog/ai-run'
import {messageBackground, messageMessages} from '@/dialog/input/message-ai'
import {useMessageStore} from '@/dialog/messages'
import {quickMsgs} from '@/dialog/quick-msgs'
import {isAiBotDialog} from '@/dialog/rules'
import {useDialogStore} from '@/dialog/store'
import type {Dialog, DialogMessage} from '@/dialog/types'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {serverNow, serverTimeToMs} from '@/system/server-time'
import {addTask} from '@/task/actions'
import {useTaskStore} from '@/task/store'
import {renderMarkdown} from '@/ui/markdown/render'
import {isAiBotUser} from '@/user/bot'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import {dayjs} from '@/utils/dayjs'
import {escapeHtml} from '@/utils/html'
import {formatTaskTime} from './data'
import {htmlToText, markdownBlocks, type Block} from './msg-body'
import {invalidParams, requireSession, sessionFilter, sessionMsg} from './dialog-session'
import {composeImages, composeModels, parseModel, startCompose, stopCompose, stopComposes, type ComposeStarted} from './ai-compose'
import {nativeActionCard, runCardAction, type NativeActionCard} from './ai-cards'
import {nativeProcess, nativeRow, type NativeProcess, type NativeRow} from './ai-process'
import {shellEmit} from './shell'

// ---------------------------------------------------------------- 消息体

interface NativeConfirm {
    id: string
    status: string
    summary: string
    targets: string[]
}

interface NativeTaskRow {
    id: number
    name: string
    note: string
    missing?: boolean
    task?: {name: string, complete: boolean, flowName: string, flowStatus: string, flowColor: string, owners: number[], end: string, overdue: boolean, today: boolean}
}

/** 卡片在时间线里只带原始数据，任务等实时信息每次补上（hydrateCard） */
type RawCard = {t: 'card', key: string, part: Pick<CardPart, 'id'> & Record<string, unknown>}

type CardBlock = {t: 'card', key: string, id: string, title: string} & (
    | {card: 'tasks', rows: NativeTaskRow[]}
    | {card: 'batch', project: string, column: string, items: {name: string, end: string}[], status: string, created: {taskId: number, name: string}[], canAct: boolean}
    | NativeActionCard
    | {card: 'fallback', blocks: Block[]}
)

type TimelineBlock
    = | NativeProcess
        | {t: 'confirm', key: string, row?: NativeRow, risk: boolean, confirm: NativeConfirm}
        | {t: 'plan', key: string, completed: number, finished: boolean, items: {text: string, status: string}[]}
        | {t: 'text', key: string, live: boolean, blocks: Block[]}

/** 主动消息的来源：source 为哪一项，key 为关掉这类时用的；project 为项目群里项目职责发的（不能在这里关），answer 为有问必答 */
interface NativeProactive {
    source: string
    key: string
    project: boolean
    answer: boolean
}

export type AiBody
    = | {kind: 'ai', status: string, mine: boolean, blocks: (TimelineBlock | CardBlock)[], error?: string, proactive?: NativeProactive, quota?: string}
        | {kind: 'expired'}

// 实时数据：进行中回复的 {parts, phase}、取不到的任务
const live = reactive({
    runs: new Map<number, {parts: readonly AiPart[], phase: string}>(),
    missingTasks: new Set<number>(),
})

// 实时内容最快多久推一次（流式输出每个 token 都会触发；原生页盖着时 WebView 不绘制，不能按帧合并）
const LIVE_INTERVAL = 100
// 过期的「...」占位：10 分钟还没有内容
const TYPING_EXPIRE = 10
// 占位回复等 Run 写回的最长时间（秒级就会写回，超时多半是插件出错）
const RUN_ATTACH_TIMEOUT = 30000
const CACHE_SIZE = 200

const blocksCache = new Map<string, Block[]>()
const plainCache = new Map<string, string>()
const timelineCache = new WeakMap<readonly AiPart[], {key: string, blocks: (TimelineBlock | RawCard)[]}>()

function remember<T>(cache: Map<string, T>, key: string, make: () => T): T {
    const cached = cache.get(key)
    if (cached !== undefined) {
        return cached
    }
    const value = make()
    cache.set(key, value)
    if (cache.size > CACHE_SIZE) {
        cache.delete(cache.keys().next().value!)
    }
    return value
}

function richBlocks(text: string, userId: number): Block[] {
    return remember(blocksCache, `${userId}|${text}`, () => markdownBlocks(text, userId))
}

function plainText(markdown: string): string {
    return remember(plainCache, markdown, () => htmlToText(renderMarkdown(markdown)))
}

/** 有 AI 内容的消息：{body, text}；其余返回 null */
export function aiContent(message: DialogMessage, userId: number): {body: AiBody, text: string} | null {
    if (message.type !== 'text' || !message.msg || typeof message.msg !== 'object') {
        return null
    }
    const ai = messageAi(message)
    if (ai) {
        return runContent(message, ai, userId)
    }
    if (String(message.msg.text) !== '...') {
        return null
    }
    if (dayjs(message.created_at).isBefore(serverNow().subtract(TYPING_EXPIRE, 'minute'))) {
        return {body: {kind: 'expired'}, text: ''}
    }
    const sender = useUserBasicStore().users.get(message.userid)
    if (sender && isAiBotUser(sender)) {
        // 单聊里发起人就是自己
        const dialog = useDialogStore().find(message.dialog_id)
        return {body: {kind: 'ai', status: 'running', mine: dialog?.type === 'user', blocks: []}, text: ''}
    }
    return null
}

/** 当前的片段：服务端仍在进行时以事件流为准，结束后以保存的为准 */
function currentParts(id: number, ai: DialogAiRun): readonly AiPart[] {
    const saved = ai.parts ?? []
    const liveParts = live.runs.get(id)?.parts ?? []
    if (isAiRunActive(ai.status)) {
        return liveParts.length ? liveParts : saved
    }
    return saved.length ? saved : liveParts
}

function runContent(message: DialogMessage, ai: DialogAiRun, userId: number): {body: AiBody, text: string} {
    const parts = currentParts(message.id, ai)
    const phase = live.runs.get(message.id)?.phase
    let status = isAiRunActive(ai.status) && phase ? phase : ai.status
    if (status === 'queued') {
        status = 'running'
    }
    // 早期没有正文片段的回复：正文在 msg.text 里（仍是占位符说明没出字就停止了，不算）
    const legacy = !isAiRunActive(status) && message.msg?.text !== '...' && !parts.some(part => part.type === 'text')
    const mine = ai.initiator === userId
    // 项目职责发到项目群的消息：卡片项目成员都能操作
    const cardActs = mine || !!ai.project_id
    const content = legacy ? legacyContent(String(message.msg?.text ?? ''), parts, status, cardActs, userId, mine, ai.error) : partsBody(parts, status, mine, userId, ai.error, cardActs)
    if (content.body.kind === 'ai' && !isAiRunActive(status)) {
        // 主动消息的来源：个人的只给接收人看，项目群里的所有人都看得到
        if (ai.proactive && (mine || ai.project_id)) {
            content.body.proactive = {source: proactiveSource(ai.proactive), key: proactiveToggleKey(ai.proactive), project: !!ai.project_id, answer: ai.proactive.key === 'project_answer'}
        }
        const quota = mine ? quotaText(ai.quota_left, message.created_at) : ''
        if (quota) {
            content.body.quota = quota
        }
    }
    return content
}

/** 早期没有正文片段的回复：正文在 msg.text 里 */
function legacyContent(text: string, parts: readonly AiPart[], status: string, cardActs: boolean, userId: number, mine: boolean, error?: string): {body: AiBody, text: string} {
    const body: AiBody = {kind: 'ai', status, mine, blocks: legacyBlocks(text, parts, userId).map(block => block.t === 'card' ? hydrateCard(block, cardActs, userId) : block)}
    if (status === 'error') {
        body.error = aiErrorText(error)
    }
    return {body, text: plainText(text)}
}

/**
 * 片段 → 原生 AI 消息体与纯文本（会话里的 AI 回复、原生 AI 助手共用）
 * @param status 原生的状态：running / waiting_confirm / done / error / cancelled
 * @param mine 当前用户是发起人（能停止、确认）
 * @param cardActs 能操作卡片（默认同 mine；项目群里项目职责的消息项目成员都能操作）
 */
export function partsBody(parts: readonly AiPart[], status: string, mine: boolean, userId: number, error?: string | null, cardActs = mine): {body: AiBody, text: string} {
    const active = isAiRunActive(status)
    const text = partsText(parts as AiPart[])
    const body: AiBody = {
        kind: 'ai',
        status,
        mine,
        blocks: timeline(parts, active, userId).map(block => block.t === 'card' ? hydrateCard(block, cardActs, userId) : block),
    }
    if (status === 'error') {
        body.error = aiErrorText(error)
    }
    return {body, text: plainText(text)}
}

/** 正文：任务链接列表变成任务卡片，其余按 Markdown */
function textBlocks(key: string, text: string, active: boolean, userId: number): (TimelineBlock | RawCard)[] {
    const segments = splitTaskLists(text, active)
    return segments.flatMap((segment, index): (TimelineBlock | RawCard)[] => {
        const segmentKey = `${key}:${index}`
        if (segment.type === 'tasks') {
            return [{t: 'card', key: segmentKey, part: {id: '', card: 'task_list', title: segment.title, data: {tasks: segment.tasks}}}]
        }
        const value = active && index === segments.length - 1 ? repairMarkdownTail(segment.text) : segment.text
        return value.trim() ? [{t: 'text', key: segmentKey, live: active, blocks: richBlocks(value, userId)}] : []
    })
}

function confirmInfo(confirm: ConfirmPart): NativeConfirm {
    return {id: confirm.id, status: confirm.status || 'pending', summary: confirm.summary || '', targets: confirmTargets(confirm)}
}

/** parts → 原生时间线（同一 parts 数组只算一次） */
function timeline(parts: readonly AiPart[], running: boolean, userId: number): (TimelineBlock | RawCard)[] {
    const key = `${running ? 1 : 0}|${userId}`
    const cached = timelineCache.get(parts)
    if (cached && cached.key === key) {
        return cached.blocks
    }
    const blocks = buildBlocks(parts, running).flatMap((block): (TimelineBlock | RawCard)[] => {
        switch (block.type) {
            case 'process':
                return [nativeProcess(block, running)]
            case 'tool':
                return [{
                    t: 'confirm',
                    key: block.key,
                    row: nativeRow(block.item, running),
                    risk: (block.item.part.risk || block.item.confirm.risk) === 'danger',
                    confirm: confirmInfo(block.item.confirm),
                }]
            case 'confirm':
                return [{t: 'confirm', key: block.key, risk: block.part.risk === 'danger', confirm: confirmInfo(block.part)}]
            case 'step':
                return [{
                    t: 'plan',
                    key: block.key,
                    completed: block.completed,
                    finished: block.finished,
                    items: block.items.map(item => ({text: item.content || '', status: item.status || 'pending'})),
                }]
            case 'card':
                return [{t: 'card', key: block.key, part: block.part}]
            case 'text':
                return textBlocks(block.key, block.text, block.live, userId)
        }
        return []
    })
    timelineCache.set(parts, {key, blocks})
    return blocks
}

function legacyBlocks(text: string, parts: readonly AiPart[], userId: number): (TimelineBlock | RawCard)[] {
    const blocks: (TimelineBlock | RawCard)[] = []
    const tails: RawCard[] = []
    let rest = text
    const pushText = (value: string) => blocks.push(...textBlocks(`text:${blocks.length}`, value.trim(), false, userId))
    parts.forEach((part, index) => {
        if (part.type !== 'card') {
            return
        }
        const card: RawCard = {t: 'card', key: `card:${part.id || index}`, part}
        const fallback = typeof part.fallback === 'string' ? part.fallback : ''
        const at = fallback ? rest.indexOf(fallback) : -1
        if (at === -1) {
            tails.push(card)
            return
        }
        pushText(rest.slice(0, at))
        blocks.push(card)
        rest = rest.slice(at + fallback.length)
    })
    pushText(rest)
    return [...blocks, ...tails]
}

function taskRow({id, name, note}: TaskListRow): NativeTaskRow {
    const row: NativeTaskRow = {id: id || 0, name: name || '', note: note || ''}
    if (!id) {
        return row
    }
    const task = useTaskStore().find(id)
    if (!task) {
        row.missing = live.missingTasks.has(id)
        return row
    }
    row.task = {
        name: task.name || '',
        complete: !!task.complete_at,
        flowName: task.flow_item_name || '',
        flowStatus: task.flow_item_status || '',
        flowColor: task.flow_item_color || '',
        owners: (task.task_user ?? []).filter(({owner}) => owner === 1).map(({userid}) => userid),
        end: task.end_at ? formatTaskTime(task.end_at) : '',
        overdue: !!task.overdue,
        today: !!task.today,
    }
    return row
}

function hydrateCard({key, part}: RawCard, canAct: boolean, userId: number): CardBlock {
    const data = part.data && typeof part.data === 'object' ? part.data as Record<string, unknown> : {}
    const base = {t: 'card' as const, key, id: String(part.id || ''), title: String(part.title || '')}
    switch (part.card) {
        case 'task_list':
            return {...base, card: 'tasks', rows: (Array.isArray(data.tasks) ? data.tasks as TaskListRow[] : []).map(taskRow)}
        case 'batch_preview': {
            const batch = data as BatchPreviewData
            const items = batch.items ?? []
            const state = (part.state ?? {}) as CardState
            const tasks = useTaskStore()
            return {
                ...base,
                card: 'batch',
                project: batch.project_name || (batch.project_id ? `#${batch.project_id}` : ''),
                column: batch.column || '',
                items: items.map(item => ({name: item.name || '', end: item.end_at ? dayjs(item.end_at).format('MM-DD HH:mm') : ''})),
                status: state.status || '',
                created: (state.created ?? []).map(({index, task_id: taskId}) => ({
                    taskId,
                    name: tasks.find(taskId)?.name || items[index]?.name || `#${taskId}`,
                })),
                canAct,
            }
        }
        default: {
            const card = nativeActionCard(part, canAct)
            return card ? {...base, ...card} : {...base, card: 'fallback', blocks: richBlocks(typeof part.fallback === 'string' ? part.fallback : '', userId)}
        }
    }
}

// ---------------------------------------------------------------- 实时订阅

interface RunEntry {
    watcher: {close: () => void} | null
    subscribing: boolean
    /** 订阅时的服务端状态（变了而事件流已结束时重新订阅） */
    status: string
    sessions: Set<string>
}

const runs = new Map<number, RunEntry>()
// session → 已请求过的任务 id
const taskRequests = new Map<string, Set<number>>()

function aiMessages(dialogId: number): (DialogMessage & {ai: DialogAiRun})[] {
    return useMessageStore().messages.flatMap(message => {
        const ai = message.dialog_id === dialogId && message.type === 'text' ? messageAi(message) : null
        return ai ? [{...message, ai}] : []
    })
}

/** 会话数据变化后调用：订阅会话里进行中的回复、取任务卡片里的任务 */
export function aiSync(session: string, dialogId: number): void {
    const list = aiMessages(dialogId)
    const active = new Map(list.filter(item => isAiRunActive(item.ai.status)).map(item => [item.id, item.ai.status]))
    active.forEach((status, id) => {
        let entry = runs.get(id)
        if (!entry) {
            entry = {watcher: null, subscribing: false, status: '', sessions: new Set()}
            runs.set(id, entry)
        }
        entry.sessions.add(session)
        if (!entry.watcher && !entry.subscribing && entry.status !== status) {
            void subscribe(id, status)
        }
    })
    runs.forEach((entry, id) => {
        if (entry.sessions.has(session) && !active.has(id)) {
            entry.sessions.delete(session)
            if (entry.sessions.size === 0) {
                dropRun(id)
            }
        }
    })
    requestTasks(session, list)
}

/** 会话关闭：不再有人看的订阅一并关闭 */
export function aiRelease(session: string): void {
    runs.forEach((entry, id) => {
        if (entry.sessions.delete(session) && entry.sessions.size === 0) {
            dropRun(id)
        }
    })
    taskRequests.delete(session)
    stopComposes(session)
}

async function subscribe(id: number, status: string): Promise<void> {
    const entry = runs.get(id)
    if (!entry || entry.watcher || entry.subscribing) {
        return
    }
    entry.subscribing = true
    entry.status = status
    let eventsUrl = ''
    try {
        const {data} = await get<{events_url?: string} | null>('assistant/run/stream', {dialog_msg_id: id})
        eventsUrl = data?.events_url ?? ''
    } catch (error) {
        console.warn('[shared-webview] ai stream', error)
    }
    entry.subscribing = false
    if (!eventsUrl || runs.get(id) !== entry) {
        return
    }
    const watcher = watchRun({
        url: apiUrl(`../${eventsUrl.replace(/^\//, '')}`),
        interval: LIVE_INTERVAL,
        onParts: parts => {
            if (runs.get(id) === entry) {
                live.runs.set(id, {parts: Object.freeze(parts), phase: live.runs.get(id)?.phase ?? ''})
            }
        },
        onPhase: phase => {
            if (runs.get(id) === entry) {
                live.runs.set(id, {parts: live.runs.get(id)?.parts ?? [], phase})
            }
        },
        // 事件流结束（完成、断开或等待确认）：最终内容由消息推送，仍在进行中时由状态变化或确认后重新订阅
        onDone: () => {
            if (entry.watcher === watcher) {
                entry.watcher = null
            }
        },
    })
    entry.watcher = watcher
}

function dropRun(id: number): void {
    const entry = runs.get(id)
    if (!entry) {
        return
    }
    runs.delete(id)
    entry.watcher?.close()
    live.runs.delete(id)
}

function textTasks(text: string): TaskListRow[] {
    return splitTaskLists(text).flatMap(segment => segment.type === 'tasks' ? segment.tasks : [])
}

/** 片段里任务卡片、任务链接列表引用的任务 id */
export function partsTaskIds(parts: readonly AiPart[]): number[] {
    return parts.flatMap(part => {
        if (part.type === 'text') {
            return textTasks(part.text)
        }
        const data = part.type === 'card' && part.card === 'task_list' ? part.data as {tasks?: TaskListRow[]} | undefined : undefined
        return data?.tasks ?? []
    }).flatMap(({id}) => id ? [id] : [])
}

/** 按 id 取一次任务（卡片显示的是生成时的任务）；requested 记已取过的 */
export function loadCardTasks(ids: number[], requested: Set<number>): void {
    const tasks = useTaskStore()
    for (const id of ids) {
        if (requested.has(id)) {
            continue
        }
        requested.add(id)
        tasks.loadOne(id, {archived: 'all'}).catch(() => {
            if (!tasks.find(id)) {
                live.missingTasks.add(id)
            }
        })
    }
}

/** 任务卡片里的任务按 id 取一次最新数据（卡片显示的是生成时的任务） */
function requestTasks(session: string, list: (DialogMessage & {ai: DialogAiRun})[]): void {
    let requested = taskRequests.get(session)
    if (!requested) {
        requested = new Set()
        taskRequests.set(session, requested)
    }
    for (const message of list) {
        const parts = currentParts(message.id, message.ai)
        const ids = partsTaskIds(parts)
        // 早期回复的正文在 msg.text 里
        if (!parts.some(part => part.type === 'text')) {
            ids.push(...textTasks(String(message.msg?.text ?? '')).flatMap(({id}) => id ? [id] : []))
        }
        loadCardTasks(ids, requested)
    }
}

// ---------------------------------------------------------------- 会话信息

type AiDialogInfo = {
    sessions: boolean
    historyUnread: boolean
    models?: {list: {value: string, label: string, group: string}[], current: string}
    mode?: {current: AiMode, options: AiMode[]}
}

/**
 * AI 机器人会话的 AI 信息；其他会话为 null
 * - models.list 的 group 是来源名
 * - mode：当前权限模式和能选的（不超过管理员设的最高允许），员工私聊才有
 */
export function aiDialogInfo(dialog: Dialog, historyUnread: boolean): AiDialogInfo | null {
    if (!isAiBotDialog(dialog)) {
        return null
    }
    const quick = quickMsgs(dialog)
    const config = quick.find(item => item.key === '~ai-model-select')?.config
    const info: AiDialogInfo = {
        sessions: quick.some(item => item.key === '~ai-session-create' || item.key === '~ai-session-history'),
        historyUnread,
    }
    const list = Array.isArray(config?.models) ? config.models : []
    if (list.length > 0) {
        info.models = {
            list: list.map(({value, label, group}) => ({value: String(value), label: String(label || value), group: String(group ?? '')})),
            current: config?.model ?? '',
        }
    }
    if (isAiMode(config?.mode)) {
        info.mode = {current: config.mode, options: (config.modes ?? []).filter(isAiMode)}
    }
    return info
}

/** AI 员工私聊当前分段的最后一轮（我发起、已结束），规则同网页长按菜单；其他会话为 null */
function sessionAiTurn(dialogId: number) {
    const dialog = useDialogStore().find(dialogId)
    if (!dialog || !isAiBotDialog(dialog)) {
        return null
    }
    const inSession = sessionFilter(dialogId)
    const rows = useMessageStore().messages.filter(item => item.dialog_id === dialogId && inSession(item)).sort((a, b) => a.id - b.id)
    return lastAiTurn(rows, useUserStore().userId)
}

/** 最后一轮的标记：回复上 regenerate（重新生成），文本提问上 question（编辑问题的原文，不含图片） */
export function aiTurnMarks(dialogId: number): Map<number, {regenerate: true} | {question: string}> {
    const marks = new Map<number, {regenerate: true} | {question: string}>()
    const turn = sessionAiTurn(dialogId)
    if (turn) {
        marks.set(turn.reply.id, {regenerate: true})
        if (turn.ask?.type === 'text') {
            marks.set(turn.ask.id, {question: questionText(turn.ask)})
        }
    }
    return marks
}

// ---------------------------------------------------------------- 操作

function aiMsg(session: unknown, id: unknown): DialogMessage & {ai: DialogAiRun} {
    const message = sessionMsg(session, id)
    const ai = messageAi(message)
    if (!ai) {
        invalidParams()
    }
    return {...message, ai}
}

/** 同 aiMsg，但占位回复还没写回 msg.ai 时等它写回（占位期间就能点停止） */
function waitAiMsg(session: unknown, id: unknown): Promise<DialogMessage> {
    const message = sessionMsg(session, id)
    if (messageAi(message)) {
        return Promise.resolve(message)
    }
    const messages = useMessageStore()
    return new Promise((resolve, reject) => {
        const stop = watch(() => {
            const found = messages.find(message.id)
            return !!found && !!messageAi(found)
        }, attached => {
            if (attached) {
                clearTimeout(timer)
                stop()
                resolve(message)
            }
        })
        const timer = setTimeout(() => {
            stop()
            reject(new Error('Invalid params'))
        }, RUN_ATTACH_TIMEOUT)
    })
}

function submitCard(msgId: number, cardId: string, action: string, extra: Record<string, unknown> = {}) {
    return post('assistant/card/action', {dialog_msg_id: msgId, card_id: cardId, action, ...extra})
}

function cardPart(message: DialogMessage & {ai: DialogAiRun}, cardId: unknown): CardPart | null {
    const part = currentParts(message.id, message.ai).find(item => item.type === 'card' && item.id === cardId)
    return part?.type === 'card' ? part : null
}

async function batchCreate({session, id, cardId, rows}: {session: string, id: number, cardId: string, rows: unknown}) {
    const message = aiMsg(session, id)
    return createBatch(cardPart(message, cardId), rows, created => submitCard(message.id, String(cardId), 'batch_create', {created}))
}

/**
 * 批量建任务卡片：逐条创建原生改过名称的行，创建成功的写回卡片状态（submit）；返回 {created, errors}（各行失败原因）
 * 会话里的 AI 回复、原生 AI 助手共用
 */
export async function createBatch(part: CardPart | null | undefined, rows: unknown, submit: (created: {index: number, task_id: number}[]) => Promise<unknown>) {
    const state = part?.state as CardState | undefined
    if (!part || part.card !== 'batch_preview' || state?.status) {
        invalidParams()
    }
    const data = (part.data ?? {}) as BatchPreviewData
    const items = data.items ?? []
    const created: {index: number, task_id: number}[] = []
    const errors: Record<number, string> = {}
    for (const row of Array.isArray(rows) ? rows as {index: number, name: unknown}[] : []) {
        const item = items[row.index]
        const name = String(row.name ?? '').trim()
        if (!item || !name) {
            continue
        }
        try {
            const result = await addTask(batchTask(data, item, name))
            created.push({index: row.index, task_id: result.data.id})
        } catch (error) {
            errors[row.index] = error instanceof ApiError && error.message ? error.message : $L('创建失败')
        }
    }
    if (created.length > 0) {
        await submit(created)
    }
    return {created: created.length, errors}
}

interface ComposeParams {
    session: string
    prompt: unknown
    model: unknown
    draft?: unknown
    replyId?: unknown
    /** 接着哪个会话追问（第一次生成不给） */
    conversationId?: unknown
    /** 重新生成哪条回复（prompt 给那一轮的要求） */
    regenerateId?: unknown
    /** 重新生成时改了那轮的要求 */
    edited?: unknown
    /** 这轮带的图片（compose.upload 返回的路径） */
    images?: unknown
}

/**
 * 输入区的 AI 生成：按需求生成一条消息，可接着追问、重新生成最后一轮；返回 {id, conversationId, messageId}
 * 内容经 ai.compose 推送 {session, id, text, status: running | done | error | cancelled, error?}
 */
async function compose({session, prompt, model, draft = '', replyId = 0, conversationId = 0, regenerateId = 0, edited, images}: ComposeParams): Promise<ComposeStarted> {
    const {dialogId} = requireSession(session)
    const input = String(prompt ?? '').trim()
    const paths = composeImages(images)
    const dialog = useDialogStore().find(dialogId)
    if ((!input && !paths.length && !Number(regenerateId)) || !parseModel(model) || !dialog) {
        invalidParams()
    }
    // 只带图片时同网页：以「请直接生成」代替要求
    const text = input || emptyComposeText()
    const quoted = Number(replyId) > 0 ? useMessageStore().find(Number(replyId)) : undefined
    const background = messageBackground(dialog, quoted, escapeHtml(String(draft ?? '')))
    return startCompose({
        owner: session,
        scope: 'message',
        scopeRef: String(dialogId),
        model: String(model),
        text,
        system: buildComposeSystem(context => messageMessages(background, context), input),
        conversationId: Number(conversationId) || 0,
        regenerateId: Number(regenerateId) || 0,
        edited: !!edited,
        images: paths,
        onUpdate: (id, update) => shellEmit('ai.compose', {session, id, ...update}),
    })
}

/**
 * AI 相关的协议方法；refetch 为重新取会话最新一页（换了 AI 会话后，本地旧会话的消息随之清掉）
 */
export function dialogAiHandlers(refetch: (session: string) => Promise<unknown>) {
    return {
        'ai.cancel': async ({session, id}: {session: string, id: number}) => {
            const message = await waitAiMsg(session, id)
            await post('assistant/cancel', {dialog_msg_id: message.id})
            return true
        },
        // 确认 / 拒绝；确认后的新一段从事件流继续，原连接已结束时重新订阅
        'ai.resume': async ({session, id, confirmId, approved}: {session: string, id: number, confirmId: string, approved: boolean}) => {
            const message = aiMsg(session, id)
            await post('assistant/resume', {dialog_msg_id: message.id, confirm_id: confirmId, approved: approved ? 1 : 0})
            const entry = runs.get(message.id)
            if (entry && !entry.watcher) {
                void subscribe(message.id, 'running')
            }
            return true
        },
        'ai.cardAction': async ({session, id, cardId, action}: {session: string, id: number, cardId: string, action: string}) => {
            const message = aiMsg(session, id)
            await submitCard(message.id, String(cardId), String(action))
            return true
        },
        'ai.batchCreate': batchCreate,
        'ai.cardRun': async ({session, id, cardId, action, ...params}: {session: string, id: number, cardId: string, action: string, text?: unknown, confirmed?: unknown}) => {
            const message = aiMsg(session, id)
            return runCardAction(cardPart(message, cardId), String(action), params, (name, extra) => submitCard(message.id, String(cardId), name, extra))
        },
        // 最后一轮的重新生成 / 编辑问题（id 为长按的回复或提问；带 text 为改过的问题）
        'ai.regenerate': async ({session, id, text}: {session: string, id: unknown, text?: unknown}) => {
            const turn = sessionAiTurn(requireSession(session).dialogId)
            const value = text === undefined ? undefined : String(text).trim()
            if (!turn || value === '' || (value === undefined ? turn.reply.id !== Number(id) : turn.ask?.id !== Number(id))) {
                invalidParams()
            }
            await post('employee/regenerate', {msg_id: turn.reply.id, ...value === undefined ? {} : {text: value}})
            return true
        },
        // 主动消息「不再提醒这类」/ 撤销（key 为消息体 proactive.key）
        'ai.proactiveToggle': async ({session, key, enabled}: {session: string, key: unknown, enabled: unknown}) => {
            requireSession(session)
            const value = String(key ?? '')
            if (!value) {
                invalidParams()
            }
            await toggleProactive(value, !!enabled)
            return true
        },
        'ai.setModel': async ({session, model}: {session: string, model: unknown}) => {
            const {dialogId} = requireSession(session)
            const value = String(model ?? '')
            if (!value) {
                invalidParams()
            }
            await selectAiModel(dialogId, value)
            return true
        },
        'ai.setMode': async ({session, mode}: {session: string, mode: unknown}) => {
            const {dialogId} = requireSession(session)
            if (!isAiMode(mode)) {
                invalidParams()
            }
            await selectAiMode(dialogId, mode)
            return true
        },
        'ai.sessionCreate': async ({session}: {session: string}) => {
            const {dialogId} = requireSession(session)
            const {data} = await get<{id: number}>('dialog/session/create', {dialog_id: dialogId})
            useDialogStore().save({id: dialogId, session_id: data.id})
            await refetch(session)
            return true
        },
        'ai.sessionList': async ({session, page = 1}: {session: string, page?: number}) => {
            const {dialogId} = requireSession(session)
            const {data} = await get<{data?: {id: number, title?: string, is_open?: boolean, unread?: number, created_at?: string}[], current_page: number, last_page: number}>(
                'dialog/session/list', {dialog_id: dialogId, page: Number(page) || 1, pagesize: 50})
            return {
                list: (data.data ?? []).map(item => ({id: item.id, title: item.title || '', current: !!item.is_open, unread: item.unread ?? 0, createdAt: serverTimeToMs(item.created_at)})),
                hasMore: data.current_page < data.last_page,
            }
        },
        'ai.sessionOpen': async ({session, id}: {session: string, id: number}) => {
            const {dialogId} = requireSession(session)
            const {data} = await get<{id: number}>('dialog/session/open', {session_id: Number(id)})
            useDialogStore().save({id: dialogId, session_id: data.id})
            await refetch(session)
            return true
        },
        'ai.sessionRename': async ({session, id, title}: {session: string, id: number, title: unknown}) => {
            requireSession(session)
            const value = String(title ?? '').trim()
            if (!value) {
                invalidParams()
            }
            const {data} = await post<{title?: string}>('dialog/session/rename', {session_id: Number(id), title: value})
            return {title: data.title || value}
        },
        // 可选模型（与网页 AI 助手共用模型列表与上次的选择）
        'ai.composeModels': async ({session}: {session: string}) => {
            requireSession(session)
            return composeModels()
        },
        'ai.compose': compose,
        'ai.composeCancel': async ({session, id}: {session: string, id: string}) => {
            await stopCompose(String(id), session)
            return true
        },
    }
}
