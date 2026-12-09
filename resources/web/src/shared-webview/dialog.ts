/**
 * App 原生会话页的数据接口（经单 WebView 壳协议，见 bridge.md「会话」）
 *
 * 原生会话页不自己请求接口：消息、会话信息、发送都经网页的 store，与网页共用缓存、实时推送与已读逻辑。
 * 每个打开的原生会话页是一个 session，打开期间监听这个会话的数据，变化时按签名推送增量（dialog.update）。
 * - 整个会话的分页沿用消息上的 prev_id / next_id（与网页会话窗口同一套）
 * - 回复线程、按类型筛选另记一套分页（earlier / floor）：已取回 floor 及之后的消息，最早一条的 prevId 为更早一页的锚点
 *   earlier（0 为已到头，线程此时根消息排最前）；这种分页的 prev_id / next_id 是相对线程、筛选的，存入缓存时去掉
 * - 新发的文本遇到网络不通时报 offline，原生据此排队，恢复后经 msg.sendQueued 补发（表情与编辑不排队）
 */
import {effectScope, ref, watch} from 'vue'
import {ApiError, API_NETWORK_ERROR, get, post} from '@/api/client'
import {openDootaskLink} from '@/app/dootask-link'
import {meetingLinkId} from '@/app/link-rules'
import {useOtherSessionUnread} from '@/dialog/ai-session-unread'
import {useDraftStore} from '@/dialog/drafts'
import {loadMemberUsers} from '@/dialog/manage/members'
import {inputBlockText} from '@/dialog/input-block'
import {stickerHtml} from '@/dialog/input/emoji-data'
import {isMarkdownFormat} from '@/dialog/input/markdown-detect'
import {canEdit, editorContent, isMarkdown, withdraw} from '@/dialog/message-actions'
import {applyMessageChange, type MessageChange} from '@/dialog/message-change'
import {fetchMessagePage, type PageQuery} from '@/dialog/message-list'
import {isSelectable, matchType} from '@/dialog/message-rows'
import {useMessageStore} from '@/dialog/messages'
import {reportDialogOpen} from '@/dialog/open'
import {clearDot, markRead} from '@/dialog/read'
import {quickEmojis, rememberEmoji} from '@/dialog/recent-emojis'
import {isAiBotDialog} from '@/dialog/rules'
import {postText, saveSent} from '@/dialog/sending'
import {useDialogStore} from '@/dialog/store'
import {useTranslationStore} from '@/dialog/translation'
import type {Dialog, DialogMessage} from '@/dialog/types'
import {useViewingDialog} from '@/dialog/viewing'
import {$L, isLanguageName, languageList} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {apiUrl} from '@/platform/url'
import {keyboardSettings} from '@/system/keyboard'
import {serverTimeToMs} from '@/system/server-time'
import {parseAiSuggestion, runAiSuggestion} from '@/task/ai-suggestion'
import {renderMarkdown} from '@/ui/markdown/render'
import {useUserBasicStore} from '@/user/basic'
import {appLanguage, useUserStore} from '@/user/store'
import {composeHtml, htmlToCompose, type Compose} from './compose'
import {openFileWeb, openMicroAppFromNative, toNativeMember, uploadTarget} from './data'
import {dialogActionHandlers} from './dialog-actions'
import {aiContent, aiDialogInfo, aiRelease, aiSync, aiTurnMarks, dialogAiHandlers} from './dialog-ai'
import {barUserids, dialogBarHandlers, dialogBars, refreshPeer} from './dialog-bars'
import {dialogInputHandlers, releaseMentionCache} from './dialog-input'
import {invalidParams, isFiltered, MSG_TYPES, requireSession, sessionFilter, sessionMsg, sessions, type DialogSession, type MsgFilter} from './dialog-session'
import {descText, htmlToText, msgContent, msgRefUserids, reactions} from './msg-body'
import {registerShellHandlers, registerShellPreload, shellEmit, shellOpenRoute} from './shell'
import {toNativeUser, type NativeUser} from './user'
import {openNativeMeetingJoin} from './user'

const OFFLINE = 'offline'
const FILTER_PAGE = 50
const BOT_MANAGER = 'bot-manager@bot.system'
/** 整个会话取一页时，同一页已在取（网页会话窗口也开着）就等它结束再取 */
const PAGE_RETRIES = 20
const PAGE_RETRY_DELAY = 200

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

// ---------------------------------------------------------------- 转换

/** 消息正文对象 → 纯文本（正文不变时缓存里沿用同一对象，不重复解析） */
const textCache = new WeakMap<object, string>()

/** Markdown 先渲染成 HTML 再取纯文本，复制与引用预览都不带标记符号 */
function msgText(message: DialogMessage): string {
    const msg = message.msg
    if (message.type !== 'text' || !msg || typeof msg !== 'object') {
        return descText(message)
    }
    let text = textCache.get(msg)
    if (text === undefined) {
        const raw = typeof msg.text === 'string' ? msg.text : ''
        text = htmlToText(isMarkdown(message) ? renderMarkdown(raw) : raw)
        textCache.set(msg, text)
    }
    return text
}

/** 当前翻译语言下的译文（文本消息的译文与原文同格式，转成纯文本） */
function msgTranslation(message: DialogMessage) {
    const translation = useTranslationStore().find(message.id)
    if (!translation) {
        return null
    }
    const content = translation.content || ''
    return {label: translation.label || '', text: htmlToText(message.type === 'text' && isMarkdown(message) ? renderMarkdown(content) : content)}
}

function toNativeMsg(message: DialogMessage) {
    const userId = useUserStore().userId
    // AI 回复与流式输出中的消息：正文不在 msg.text 里（或还没写回）
    const ai = aiContent(message, userId)
    const translation = msgTranslation(message)
    const own = message.userid === userId
    const send = Number(message['send']) || 0
    const read = Number(message['read']) || 0
    return {
        id: message.id,
        userid: message.userid,
        type: message.type ?? '',
        text: ai ? ai.text : msgText(message),
        createdAt: serverTimeToMs(message.created_at),
        prevId: message.prev_id || 0,
        nextId: message.next_id || 0,
        read: !!message.read_at,
        ...msgContent(message, userId),
        ...(ai ? {body: ai.body} : {}),
        reactions: reactions(message, userId),
        replyNum: message.reply_num || 0,
        tag: message.tag || 0,
        todo: message.todo ? (message.todo_done ? 'done' : 'todo') : '',
        modified: !!message.modify,
        forwardable: isSelectable(message),
        ...(translation ? {translation} : {}),
        // 未完成、已完成人数（打开待办详情时先按它画骨架）
        ...(message.todo ? {todoCount: [Number(message['todo_undone_num']) || 0, Number(message['todo_done_num']) || 0]} : {}),
        ...(message.dot ? {unplayed: true} : {}),
        ...(message.userid === -1 ? {senderName: String(message.msg?.nickname ?? '')} : {}),
        ...(own ? {readPercent: message.percentage || 0, readCount: read, unreadCount: Math.max(0, send - read), editable: canEdit(message, userId)} : {}),
    }
}

/** reEdit：刚撤回可重新编辑；regenerate / question：AI 员工私聊最后一轮可重新生成 / 编辑问题（见 aiTurnMarks） */
type NativeMsg = ReturnType<typeof toNativeMsg> & {reEdit?: boolean, regenerate?: true, question?: string}

function dialogAvatar(dialog: Dialog): string {
    if (dialog.type === 'group') {
        return dialog.avatar || ''
    }
    const peer = dialog.dialog_user?.userid
    return (peer ? useUserBasicStore().users.get(peer)?.userimg : '') || String(dialog['userimg'] ?? '')
}

function toNativeDialog(dialog: Dialog, historyUnread: boolean) {
    const user = useUserStore()
    const peerId = dialog.dialog_user?.userid ?? 0
    const isBot = dialog.type === 'user' && !!dialog.bot
    return {
        id: dialog.id,
        name: dialog.name || '',
        type: dialog.type,
        groupType: dialog.group_type || '',
        avatar: dialogAvatar(dialog),
        people: Number(dialog.people) || 0,
        // 单聊真人（不含机器人和自己）才有电话按钮
        canCall: dialog.type === 'user' && !dialog.bot && peerId !== user.userId,
        peerId: dialog.type === 'user' ? peerId : 0,
        mentionIds: dialog.mention_ids ?? [],
        ai: aiDialogInfo(dialog, historyUnread),
        // 输入区可用 AI 生成消息
        aiCompose: useMicroAppStore().assistantVisible,
        // 不能发言时输入栏换成这条提示
        inputBlock: inputBlockText(dialog, user.isAdmin),
        // 键盘回车发送（网页设置项），否则换行
        enterSend: keyboardSettings.value.send_button_app === 'enter',
        // 输入 / 时可用的机器人命令：机器人管理员会话（含管理命令）或自己创建的机器人单聊
        botCommands: isBot ? (dialog.email === BOT_MANAGER ? 'manager' : dialog.bot === user.userId ? 'own' : null) : null,
        ...dialogBars(dialog),
    }
}

/** 自己刚撤回的文本消息：原位置显示占位，可以重新编辑；只在已取回的范围内显示，不影响往上翻页的缺口判断 */
function withdrawnMsgs(dialogId: number, msgs: readonly NativeMsg[]): NativeMsg[] {
    const ids = new Set(msgs.map(item => item.id))
    const minId = msgs.length > 0 ? Math.min(...ids) : 0
    const userid = useUserStore().userId
    return useDraftStore().withdraws
        .filter(item => item.dialog_id === dialogId && !ids.has(item.id) && item.id > minId)
        .map(item => ({...toNativeMsg({id: item.id, dialog_id: dialogId, userid, type: 'withdraw', msg: {}}), createdAt: item.time, reEdit: true}))
}

/**
 * 打开时的第一条未读：会话的 unread_one；AI 分段会话的 unread_one 可能在其他分段，改取当前分段已取回的消息里最早的一条别人发的未读
 */
function firstUnread(dialogId: number): number {
    const dialog = useDialogStore().find(dialogId)
    if (!dialog?.session_id) {
        return dialog?.unread_one ?? 0
    }
    const inSession = sessionFilter(dialogId)
    const userid = useUserStore().userId
    const unread = useMessageStore().messages.filter(item => item.dialog_id === dialogId && inSession(item) && !item.read_at && item.userid !== userid)
    return unread.length > 0 ? Math.min(...unread.map(item => item.id)) : 0
}

/** 线程（根消息与它的回复）或筛选出的消息；线程的回复都引用根消息，不再显示引用 */
function collectFiltered({dialogId, thread, type, earlier, floor}: DialogSession): NativeMsg[] {
    const messages = useMessageStore()
    const inSession = sessionFilter(dialogId)
    const list = messages.messages
        .filter(item => item.dialog_id === dialogId && inSession(item) && item.id >= floor && (thread > 0 ? item.reply_id === thread : matchType(item, type)))
        .sort((a, b) => a.id - b.id)
        .map((item, index) => ({...toNativeMsg(item), prevId: index === 0 ? earlier : 0, nextId: 0, ...(thread > 0 ? {reply: null} : {})}))
    const root = thread > 0 && earlier === 0 ? messages.find(thread) : undefined
    return root ? [{...toNativeMsg(root), prevId: 0, nextId: 0}, ...list] : list
}

/** 会话在缓存里的当前数据（读到的字段即为监听的依赖）；本地没有资料的用户标为 missing */
function collect(state: DialogSession) {
    let msgs: NativeMsg[]
    if (isFiltered(state)) {
        msgs = collectFiltered(state)
    } else {
        const inSession = sessionFilter(state.dialogId)
        const marks = aiTurnMarks(state.dialogId)
        msgs = useMessageStore().messages.filter(item => item.dialog_id === state.dialogId && inSession(item)).map(item => ({...toNativeMsg(item), ...marks.get(item.id)}))
        msgs.push(...withdrawnMsgs(state.dialogId, msgs))
    }
    const cached = useDialogStore().find(state.dialogId)
    const dialog = cached ? toNativeDialog(cached, state.historyUnread.value) : null
    const userids = [...new Set([
        // AI 回复里没有引用其他用户
        ...msgs.flatMap(({userid, body, reply, forward}) => [userid, ...(body.kind === 'ai' || body.kind === 'expired' ? [] : msgRefUserids({body, reply, forward}))]),
        ...(dialog ? barUserids(dialog) : []),
    ])].filter(userid => userid > 0)
    return {msgs, dialog, users: userids.map(userid => toNativeUser(userid) ?? {userid, missing: true as const})}
}

type Snapshot = ReturnType<typeof collect>
type NativeUpdate = {upsert?: NativeMsg[], remove?: number[], users?: NativeUser[], dialog?: Snapshot['dialog']}

/** 与上次推送的签名比对，返回变化的部分并更新签名；本地没有的用户先取，取回后经监听再推送 */
function diff(state: DialogSession, data: Snapshot): NativeUpdate {
    const update: NativeUpdate = {}
    const upsert: NativeMsg[] = []
    const seen = new Set<number>()
    for (const msg of data.msgs) {
        const sign = JSON.stringify(msg)
        seen.add(msg.id)
        if (state.msgs.get(msg.id) !== sign) {
            state.msgs.set(msg.id, sign)
            upsert.push(msg)
        }
    }
    const remove = [...state.msgs.keys()].filter(id => !seen.has(id))
    remove.forEach(id => state.msgs.delete(id))
    if (upsert.length > 0) {
        update.upsert = upsert
    }
    if (remove.length > 0) {
        update.remove = remove
    }
    const users: NativeUser[] = []
    for (const user of data.users) {
        if ('missing' in user) {
            if (!state.users.has(user.userid)) {
                state.users.set(user.userid, '')
                void useUserBasicStore().load(user.userid)
            }
            continue
        }
        const sign = JSON.stringify(user)
        if (state.users.get(user.userid) !== sign) {
            state.users.set(user.userid, sign)
            users.push(user)
        }
    }
    if (users.length > 0) {
        update.users = users
    }
    const dialogSign = JSON.stringify(data.dialog)
    if (data.dialog && state.dialog !== dialogSign) {
        state.dialog = dialogSign
        update.dialog = data.dialog
    }
    return update
}

function emitUpdate(session: string, update: Record<string, unknown>) {
    if (Object.keys(update).length > 0) {
        shellEmit('dialog.update', {session, ...update})
    }
}

/** 页面数据（dialog.open 的返回、打开时的首屏数据共用）；线程里的回复不存草稿（草稿属于会话） */
function pageData(dialogId: number, thread: number, snapshot: Snapshot) {
    const draft = thread > 0 ? '' : useDraftStore().draft(dialogId)?.content ?? ''
    return {
        userId: useUserStore().userId,
        language: appLanguage(),
        emojis: quickEmojis.value,
        dialog: snapshot.dialog,
        users: snapshot.users.filter((user): user is NativeUser => !('missing' in user)),
        msgs: snapshot.msgs,
        draft: htmlToCompose(draft),
    }
}

function newSession(session: string, dialogId: number, thread: number): DialogSession {
    return {
        session, dialogId, thread, type: '',
        // 线程先只显示取回的最新一页（取回前为空）
        earlier: 0, floor: thread > 0 ? Number.MAX_SAFE_INTEGER : 0,
        scope: effectScope(true), historyUnread: ref(false), msgs: new Map(), users: new Map(), dialog: '',
    }
}

// ---------------------------------------------------------------- 分页

/** 取线程或筛选的一页（只用 prev_id），存入时去掉相对线程、筛选的 prev_id / next_id */
async function fetchFiltered(state: DialogSession, prevId = 0): Promise<void> {
    const {thread, type} = state
    const {data} = await get<{list?: DialogMessage[]}>('dialog/msg/list', {
        dialog_id: state.dialogId, msg_id: thread, msg_type: type, prev_id: prevId, pagesize: FILTER_PAGE,
    })
    const list = Array.isArray(data.list) ? data.list : []
    // 列表按 id 倒序，最后一条带着更早一页的锚点
    const earlier = list.at(-1)?.prev_id || 0
    const messages = useMessageStore()
    messages.save(list.map(item => {
        const cached = messages.find(item.id)
        return {...item, prev_id: cached?.prev_id, next_id: cached?.next_id}
    }))
    // 会话已关闭，或取的过程中换了筛选
    if (sessions.get(state.session) !== state || state.thread !== thread || state.type !== type) {
        return
    }
    state.earlier = earlier
    state.floor = earlier > 0 ? Math.min(...list.map(item => item.id)) : 0
    emitUpdate(state.session, diff(state, collect(state)))
}

/** 取整个会话的一页；同一页已在取时等它结束再取 */
async function fetchDialogPage(query: PageQuery): Promise<void> {
    for (let attempt = 0; ; attempt++) {
        if (await fetchMessagePage(query)) {
            break
        }
        if (attempt >= PAGE_RETRIES) {
            throw new Error('Loading')
        }
        await sleep(PAGE_RETRY_DELAY)
    }
    // 取回后才清掉作为锚点的 prev_id / next_id，等监听的推送也完成
    await sleep(0)
}

/** 取一页；新消息经 dialog.update 推送，推送完再返回（原生据此结束加载状态） */
async function fetchPage(session: string, params: Omit<PageQuery, 'dialog_id'> = {}): Promise<true> {
    const state = requireSession(session)
    if (isFiltered(state)) {
        await fetchFiltered(state, params.prev_id)
    } else {
        await fetchDialogPage({dialog_id: state.dialogId, ...params})
    }
    return true
}

// ---------------------------------------------------------------- 打开、关闭

/** 打开原生会话页时随带的首屏数据：会话在缓存里时才有；要定位到某条消息时先显示的最新消息会被替换，不带 */
function preload({dialogId, msgId}: {dialogId: string, msgId?: string}) {
    const id = Number(dialogId)
    if (Number(msgId) > 0 || !useDialogStore().find(id)) {
        return null
    }
    const state = newSession('', id, 0)
    return pageData(id, 0, collect(state))
}

/** 先回缓存里的数据（首屏立即可显示），再取最新一页，结果经 dialog.update 推送 */
async function openSession({session, dialogId, thread}: {session: string, dialogId: unknown, thread?: unknown}) {
    const id = Number(dialogId)
    const root = Number(thread) || 0
    if (!session || !(id > 0)) {
        invalidParams()
    }
    closeSession(session)
    const dialogs = useDialogStore()
    const messages = useMessageStore()
    if (!dialogs.find(id)) {
        await dialogs.loadOne(id)
    }
    if (root > 0 && !messages.find(root)) {
        const {data} = await get<DialogMessage>('dialog/msg/one', {msg_id: root})
        messages.save(data)
    }
    const state = newSession(session, id, root)
    sessions.set(session, state)
    const snapshot = collect(state)
    diff(state, snapshot)
    state.scope.run(() => {
        // 正在看：新消息不计未读、不弹通知
        useViewingDialog(id)
        if (root === 0) {
            state.historyUnread = useOtherSessionUnread(() => dialogs.find(id), () => {
                const dialog = dialogs.find(id)
                return !!dialog && isAiBotDialog(dialog)
            })
        }
        watch(() => collect(state), data => {
            emitUpdate(session, diff(state, data))
            aiSync(session, id)
        })
    })
    if (root === 0) {
        messages.enter(id)
        reportDialogOpen(id)
    }
    aiSync(session, id)
    refreshPeer(dialogs.find(id))
    // 原生在同步之后才定位并开始上报已读，此时的 unread_one 即打开时的第一条未读（线程从头看，不定位）
    const first = root > 0 ? fetchFiltered(state) : fetchDialogPage({dialog_id: id})
    first.then(() => {
        emitUpdate(session, {synced: true, unreadOne: root > 0 ? 0 : firstUnread(id)})
    }, (error: unknown) => {
        emitUpdate(session, {error: error instanceof Error ? error.message : String(error)})
    })
    return pageData(id, root, snapshot)
}

function closeSession(session: string): true {
    const state = sessions.get(session)
    if (!state) {
        return true
    }
    sessions.delete(session)
    state.scope.stop()
    aiRelease(session)
    releaseMentionCache(session)
    // 线程关闭时会话页（网页或原生）还在，不能按关闭会话裁剪消息
    if (state.thread === 0) {
        useMessageStore().leave(state.dialogId)
        useDraftStore().tagDraft(state.dialogId)
    }
    return true
}

// ---------------------------------------------------------------- 发送

/** 发出（或编辑）后更新缓存，返回这次的增量与这条消息的 id；增量随回应返回，原生在同一次更新里换掉待发送占位 */
function afterSent(state: DialogSession, message: DialogMessage, isUpdate: boolean) {
    saveSent(message, isUpdate)
    return {update: sessions.get(state.session) === state ? diff(state, collect(state)) : {}, id: message.id}
}

/** 原生发送中的文本、语音：localId → 中止请求用的控制器（msg.cancelSend） */
const sendingJobs = new Map<string, AbortController>()

/** 带 localId 的发送登记成可取消，发完（成功、失败、取消）即注销 */
async function cancellable<T>(localId: unknown, run: (signal?: AbortSignal) => Promise<T>): Promise<T> {
    const key = String(localId ?? '')
    if (!key) {
        return run()
    }
    const controller = new AbortController()
    sendingJobs.set(key, controller)
    try {
        return await run(controller.signal)
    } finally {
        sendingJobs.delete(key)
    }
}

interface SendParams extends Partial<Compose> {
    emoticon?: {asset?: unknown, name?: unknown, src?: unknown}
    /** auto：与网页一样按内容判断是否 Markdown */
    format?: 'auto' | 'md' | 'text'
    silence?: boolean
    replyId?: number
    updateId?: number
}

/** 新发的文本网络不通时报 offline（原生排队），表情与编辑照常报错 */
async function sendCompose(dialogId: number, {text, mentions, html: rich, emoticon, format = 'auto', silence = false, replyId = 0, updateId = 0}: SendParams, signal?: AbortSignal) {
    const raw = String(text ?? '')
    const html = emoticon
        ? stickerHtml({asset: String(emoticon.asset ?? ''), name: String(emoticon.name ?? ''), src: String(emoticon.src ?? '')})
        : composeHtml({text: raw, mentions, html: rich})
    const md = !emoticon && (format === 'md' || (format === 'auto' && isMarkdownFormat(html)))
    const update = Number(updateId) || 0
    try {
        return await postText({dialogId, text: md ? raw : html, md, silence: !!silence, replyId: Number(replyId) || 0, updateId: update}, {checkNetwork: false, signal})
    } catch (error) {
        throw error instanceof ApiError && error.ret === API_NETWORK_ERROR && !emoticon && !update ? new Error(OFFLINE) : error
    }
}

/** 编辑、重新编辑放回输入栏的内容：Markdown 原样，其余转成输入栏格式 */
function inputContent(message: DialogMessage) {
    if (isMarkdown(message)) {
        return {text: String(message.msg?.text ?? ''), mentions: [], md: true}
    }
    return {...htmlToCompose(editorContent(message)), md: false}
}

// ---------------------------------------------------------------- 链接

/**
 * 文件分享码：上传的文件返回下载信息由原生用系统打开；在线文档（文本、思维导图、流程图等）只有网页能打开，用单文件页
 */
async function fileByCode(code: string) {
    const {data} = await get<{id: number, name: string, ext?: string, type: string, size?: number, content_url?: string}>('file/one', {id: code, with_url: 'yes'})
    if (data.content_url && !['folder', 'document', 'mind', 'drawio'].includes(data.type)) {
        return {id: data.id, url: data.content_url, name: data.ext ? `${data.name}.${data.ext}` : data.name, size: data.size || 0}
    }
    openFileWeb(`/single/file/${code}`, data.name, data.size || 0)
    return null
}

/**
 * 点消息里的链接：dootask:// 的项目、文件等网页页面叠一层 H5 打开；leave 表示跳到了主页面底栏那几页，原生页要退出才看得到；
 * 文件分享码指向上传的文件时 file 为下载信息；AI 建议的采纳 / 忽略在这里执行完，toast 为成功提示；
 * 本站会议链接开原生加入会议弹窗，其他网址 external 为 true，由原生打开（http(s) 走应用内浏览器，其余走系统）
 */
async function openLink({href}: {href: unknown}) {
    const url = String(href ?? '')
    const suggestion = parseAiSuggestion(url)
    if (suggestion) {
        return {leave: false, toast: await runAiSuggestion(suggestion)}
    }
    if (!url.startsWith('dootask://')) {
        const meetingid = meetingLinkId(url, new URL(apiUrl('../')).host)
        if (meetingid) {
            openNativeMeetingJoin(meetingid)
        }
        return {leave: false, external: !meetingid}
    }
    let leave = false
    let file: Promise<Awaited<ReturnType<typeof fileByCode>>> | null = null
    openDootaskLink(url, {
        navigate: route => {
            leave = shellOpenRoute(route)
        },
        openFileCode: code => {
            file = fileByCode(code)
        },
    })
    return {leave, file: file ? await file : null}
}

// ---------------------------------------------------------------- 登记

export function setupSharedWebViewDialog(): void {
    registerShellPreload<{dialogId: string, msgId?: string}>('dialog', preload)
    registerShellHandlers({
        'dialog.open': openSession,
        'dialog.close': ({session}: {session: string}) => closeSession(String(session ?? '')),
        'dialog.loadEarlier': ({session, prevId}: {session: string, prevId: number}) => fetchPage(session, {prev_id: Number(prevId) || 0}),
        'dialog.loadNewer': ({session, nextId}: {session: string, nextId: number}) => fetchPage(session, {next_id: Number(nextId) || 0}),
        // 取目标消息前后的一页（跳到不在缓存里的消息），返回是否取到了它（已删除的取不到）
        'dialog.loadAround': async ({session, id}: {session: string, id: number}) => {
            const state = requireSession(session)
            const target = Number(id)
            const has = () => collectFiltered(state).some(item => item.id === target)
            if (isFiltered(state)) {
                // 只会跳到更早的消息：往前翻到取回它（或已翻过它的位置）为止
                while (state.earlier > 0 && state.floor > target && !has()) {
                    await fetchFiltered(state, state.earlier)
                }
                return has()
            }
            await fetchPage(session, {position_id: target})
            const targetMsg = useMessageStore().find(target)
            return !!targetMsg && targetMsg.dialog_id === state.dialogId && sessionFilter(state.dialogId)(targetMsg)
        },
        // 按消息类型筛选（空即看全部）：先把已缓存的同类消息列出来（带上 filter，原生随这批一起换筛选只重画一次），取回第一页后返回
        'dialog.filter': async ({session, type}: {session: string, type?: unknown}) => {
            const state = requireSession(session)
            const value = String(type ?? '') as MsgFilter
            if (state.thread > 0 || (value && !MSG_TYPES.includes(value))) {
                invalidParams()
            }
            if (state.type === value) {
                return true
            }
            state.type = value
            state.earlier = 0
            state.floor = 0
            shellEmit('dialog.update', {session, filter: value, ...diff(state, collect(state))})
            return fetchPage(session)
        },
        'dialog.read': ({session, ids}: {session: string, ids: unknown}) => {
            const {dialogId} = requireSession(session)
            const messages = useMessageStore()
            for (const id of Array.isArray(ids) ? ids : []) {
                const message = messages.find(Number(id))
                if (message?.dialog_id === dialogId) {
                    markRead(message)
                }
            }
            return true
        },
        // 会话成员（@、待办、会议邀请的候选，不含不能 @ 的 AI 员工），同时更新会话的人数
        'dialog.members': async ({session}: {session: string}) =>
            (await loadMemberUsers(requireSession(session).dialogId)).filter(member => member.mentionable !== false).map(toNativeMember),
        // 与网页输入框共用草稿（会话列表据此显示草稿标记）
        'dialog.saveDraft': ({session, text, mentions, html}: {session: string} & Partial<Compose>) => {
            const {dialogId, thread} = requireSession(session)
            if (thread === 0) {
                useDraftStore().saveDraft(dialogId, String(text ?? '').trim() ? composeHtml({text, mentions, html}) : '')
            }
            return true
        },
        // localId：原生的待发送占位，带上才能 msg.cancelSend 取消
        'msg.sendText': async ({session, localId, ...params}: {session: string, localId?: string} & SendParams) => {
            const state = requireSession(session)
            const message = await cancellable(localId, signal => sendCompose(state.dialogId, params, signal))
            return afterSent(state, message, (Number(params.updateId) || 0) > 0)
        },
        // 取消发送中的文本、语音：中止请求返回 true；请求已经结束（已发出或失败）返回 false
        'msg.cancelSend': ({localId}: {localId: string}) => {
            const controller = sendingJobs.get(String(localId))
            controller?.abort()
            return !!controller
        },
        // 断网时排队的文本恢复后补发：不依赖打开着的会话页，发出的消息经缓存推给正在看的会话
        'msg.sendQueued': async ({localId, dialogId, ...params}: {localId?: string, dialogId: unknown} & SendParams) => {
            const id = Number(dialogId)
            if (!(id > 0)) {
                invalidParams()
            }
            saveSent(await cancellable(localId, signal => sendCompose(id, params, signal)), false)
            return true
        },
        'msg.editContent': ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            if (!canEdit(message, useUserStore().userId)) {
                throw new Error($L('该消息不支持编辑'))
            }
            return inputContent(message)
        },
        'msg.withdrawnContent': ({session, id}: {session: string, id: number}) => {
            const {dialogId} = requireSession(session)
            const item = useDraftStore().withdraws.find(withdrawn => withdrawn.id === Number(id) && withdrawn.dialog_id === dialogId)
            if (!item) {
                throw new Error($L('记录不存在'))
            }
            return inputContent({id: item.id, dialog_id: dialogId, userid: useUserStore().userId, type: 'text', msg: item.msg})
        },
        // 文件消息的详情页（在线预览、下载），与网页点文件消息一样
        'msg.openFile': ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            if (message.type !== 'file') {
                invalidParams()
            }
            openFileWeb(`/single/file/msg/${message.id}`, String(message.msg?.name ?? ''), Number(message.msg?.size) || 0)
            return true
        },
        'dialog.openLink': openLink,
        // 消息里的微应用（配置由消息体解析时带出），叠一层 H5 显示
        'dialog.openMicroApp': ({config}: {config: unknown}) => openMicroAppFromNative(config),
        // 原生自己上传（文件在原生侧），成功后调 msg.fileSent
        'msg.uploadTarget': ({session}: {session: string}) => uploadTarget(requireSession(session).dialogId),
        'msg.fileSent': ({session, data}: {session: string, data: unknown}) => {
            const state = requireSession(session)
            const message = data as DialogMessage | null
            if (!message || typeof message !== 'object' || !(Number(message.id) > 0)) {
                invalidParams()
            }
            return afterSent(state, message, false)
        },
        // base64 为带 data:audio/...;base64, 前缀的录音，duration 毫秒
        'msg.sendRecord': async ({session, localId, base64, duration, replyId}: {session: string, localId?: string, base64: string, duration: number, replyId?: number}) => {
            const state = requireSession(session)
            const {data} = await cancellable(localId, signal => post<DialogMessage>('dialog/msg/sendrecord', {dialog_id: state.dialogId, reply_id: Number(replyId) || 0, base64, duration}, {signal}))
            return afterSent(state, data, false)
        },
        // translate：识别后翻译成的语言，空为不翻译
        'msg.convertRecord': async ({session, base64, duration, translate}: {session: string, base64: string, duration: number, translate?: string}) => {
            const {dialogId} = requireSession(session)
            const {data} = await post<string>('dialog/msg/convertrecord', {dialog_id: dialogId, base64, duration, translate: translate ?? ''})
            if (!data) {
                throw new Error($L('转文字失败'))
            }
            return data
        },
        // 表情回应（已回应的再点即取消），返回新的快捷表情
        'msg.react': async ({session, id, symbol}: {session: string, id: number, symbol: unknown}) => {
            const message = sessionMsg(session, id)
            const value = String(symbol ?? '')
            if (!value) {
                invalidParams()
            }
            rememberEmoji(value)
            const {data} = await get<DialogMessage>('dialog/msg/emoji', {msg_id: message.id, symbol: value})
            useMessageStore().save(data)
            return {emojis: quickEmojis.value}
        },
        'msg.voice2text': async ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            const {data} = await get<DialogMessage>('dialog/msg/voice2text', {msg_id: message.id})
            useMessageStore().save(data)
            return true
        },
        // 译文随消息推送；language 为改用的语言（成功后记住），force 为重新翻译，hide 为隐藏译文
        'msg.translate': async ({session, id, language, force, hide}: {session: string, id: number, language?: unknown, force?: boolean, hide?: boolean}) => {
            const message = sessionMsg(session, id)
            const translations = useTranslationStore()
            if (hide) {
                translations.hide(message.id)
                return true
            }
            const target = isLanguageName(language) ? language : translations.language
            await translations.request(message.id, target, !!force)
            translations.setLanguage(target)
            return true
        },
        'msg.translateLanguages': () => ({
            languages: Object.entries(languageList).map(([value, label]) => ({value, label})),
            active: useTranslationStore().language,
        }),
        // 标注 / 取消标注；产生的系统提示与网页一样存入并更新会话最后一条
        'msg.tag': async ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            const {data} = await get<MessageChange>('dialog/msg/tag', {msg_id: message.id})
            applyMessageChange(data)
            return true
        },
        'msg.favorited': async ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            const {data} = await get<{favorited?: boolean}>('users/favorite/check', {type: 'message', id: message.id})
            return !!data.favorited
        },
        // 提示由原生显示，收藏后带「修改备注」按钮
        'msg.favorite': async ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            const {data, msg} = await post<{favorited?: boolean, remark?: string}>('users/favorite/toggle', {type: 'message', id: message.id})
            return {favorited: !!data.favorited, msg, remark: data.remark || ''}
        },
        'msg.favoriteRemark': async ({session, id, remark}: {session: string, id: number, remark?: unknown}) => {
            const message = sessionMsg(session, id)
            const {editFavoriteRemark} = await import('@/app/favorite')
            editFavoriteRemark('message', message.id, String(remark ?? ''))
            return true
        },
        'msg.withdraw': async ({session, id}: {session: string, id: number}) => {
            await withdraw(sessionMsg(session, id))
            return true
        },
        // 收到的语音播放过了，去掉未播放红点（与网页点气泡一样）
        'msg.played': ({session, id}: {session: string, id: number}) => {
            void clearDot(sessionMsg(session, id))
            return true
        },
        'i18n.translate': ({texts}: {texts: unknown}) => (Array.isArray(texts) ? texts : []).map(text => $L(String(text))),
        ...dialogAiHandlers(session => fetchPage(session)),
        ...dialogBarHandlers(afterSent),
        ...dialogActionHandlers(afterSent),
        ...dialogInputHandlers(),
    })
}
