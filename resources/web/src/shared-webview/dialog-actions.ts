/**
 * App 原生会话页长按菜单与消息卡片的操作（见 bridge.md 方法表）：转发、下载、新任务、待办，投票、接龙、勾选、长文、合并转发详情、会议
 * - 卡片操作发出（或更新）的消息经 afterSent 存入缓存并回差量
 * - 转发两个开关（显示原发送者、AI 开启新会话）与网页转发确认框共用上次的选择
 */
import {useLocalStorage} from '@vueuse/core'
import {get, post} from '@/api/client'
import {mergedChainList} from '@/dialog/compose/word-chain'
import {forwardMessages, startAiSessions} from '@/dialog/forward/forward'
import {messageTaskContent} from '@/dialog/message-task'
import {useMessageStore} from '@/dialog/messages'
import {presetRemindAt, setTodoRemind, submitTodo, todoQuickUsers, type RemindPreset, type TodoBody} from '@/dialog/todo'
import type {DialogMessage} from '@/dialog/types'
import {serverTimeToMs} from '@/system/server-time'
import {appLanguage, useUserStore} from '@/user/store'
import {msgFileUrl} from './data'
import {listUsers} from './dialog-bars'
import {invalidParams, requireSession, sessionMsg, type DialogSession} from './dialog-session'
import {nativeMeetingJoin, nativeMeetingStart} from './meeting'
import {longTextBlocks, msgContent, msgRefUserids} from './msg-body'

type AfterSent = (state: DialogSession, message: DialogMessage, isUpdate: boolean) => unknown

interface ForwardParams {
    session: string
    ids: unknown
    merge?: boolean
    targets: unknown
    showSource?: boolean
    message?: string
    aiNew?: boolean
    aiUserids?: unknown
}

const PRESETS: RemindPreset[] = ['1h', 'tonight', 'tomorrow']

/** 提醒时间（服务器时区）：预设或原生选的「年-月-日 时:分」，空为不提醒 */
function remindAt(remind: unknown): string {
    if (PRESETS.includes(remind as RemindPreset)) {
        return presetRemindAt(remind as RemindPreset)
    }
    return typeof remind === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(remind) ? `${remind}:00` : ''
}

const numbers = (value: unknown): number[] => Array.isArray(value) ? value.map(Number).filter(id => id > 0) : []

export function dialogActionHandlers(afterSent: AfterSent) {
    const showSource = useLocalStorage('forwarder.sender', true)
    const aiNew = useLocalStorage('forwarder.ainew', true)

    async function postCard(url: string, state: DialogSession, data: Record<string, unknown>, isUpdate: boolean) {
        const result = await post<DialogMessage>(url, {dialog_id: state.dialogId, ...data})
        return afterSent(state, result.data, isUpdate)
    }

    return {
        'forward.options': () => ({showSource: showSource.value, aiNew: aiNew.value}),
        /**
         * 转发：单条、逐条或合并；targets 为 "u:用户id" / "d:会话id"
         * aiNew 只在选了 AI 时传（记住开关），为 true 时先给 aiUserids 里的每个 AI 开新会话
         */
        'msg.forward': async (params: ForwardParams) => {
            const ids = (Array.isArray(params.ids) ? params.ids : []).map(id => sessionMsg(params.session, id).id)
            const targets = Array.isArray(params.targets) ? params.targets.map(String) : []
            if (ids.length === 0 || targets.length === 0) {
                invalidParams()
            }
            const pick = (prefix: string) => targets.filter(id => id.startsWith(prefix)).map(id => Number(id.slice(prefix.length)))
            const merge = !!params.merge
            const source = params.showSource !== false
            if (!merge) {
                showSource.value = source
            }
            if (typeof params.aiNew === 'boolean') {
                aiNew.value = params.aiNew
                if (params.aiNew) {
                    await startAiSessions(numbers(params.aiUserids))
                }
            }
            const msg = await forwardMessages({ids, merge, dialogids: pick('d:'), userids: pick('u:'), showSource: source, message: String(params.message ?? '')})
            return {msg}
        },
        // 文件消息的下载地址（带身份）与文件名
        'msg.download': ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            if (message.type !== 'file') {
                invalidParams()
            }
            return {url: msgFileUrl(message.id), name: String(message.msg?.name || message.id)}
        },
        // 用文本消息新建任务：正文转成任务描述 HTML，由原生新建任务页填入
        'msg.newTask': ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            if (message.type !== 'text') {
                invalidParams()
            }
            return {content: messageTaskContent(message)}
        },
        'msg.todoOptions': ({session, id}: {session: string, id: number}) => ({quick: todoQuickUsers(sessionMsg(session, id), useUserStore().userId)}),
        /**
         * 设待办（type 为 all 所有成员，user 为 userids 指定成员）或取消待办（cancel）
         * remind 见 remindAt，不传则不动已有成员的提醒（编辑成员时）
         */
        'msg.todo': async ({session, id, type, userids, remind}: {session: string, id: number, type: string, userids?: unknown, remind?: unknown}) => {
            const message = sessionMsg(session, id)
            const body: TodoBody = type === 'cancel'
                ? {msg_id: message.id, type: 'user', userids: []}
                : {msg_id: message.id, type: type === 'all' ? 'all' : 'user', userids: numbers(userids)}
            if (type !== 'cancel' && remind !== undefined) {
                body.remind_at = remindAt(remind)
            }
            const msg = await submitTodo(body)
            if (msg === null) {
                throw new Error('Busy')
            }
            return {msg}
        },
        // 待办名单：未完成的带提醒时间，已完成的带完成时间（毫秒时间戳，0 为没有）
        'msg.todoList': async ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            const {data} = await get<{userid: number, done_at?: string | null, remind_at?: string | null}[]>('dialog/msg/todolist', {msg_id: message.id})
            const rows = Array.isArray(data) ? data : []
            const withUsers = async (list: typeof rows, field: 'done_at' | 'remind_at') => {
                const users = await listUsers(list.map(row => row.userid))
                return users.map((user, index) => ({...user, time: serverTimeToMs(list[index]![field])}))
            }
            const [undone, done] = await Promise.all([
                withUsers(rows.filter(row => !row.done_at), 'remind_at'),
                withUsers(rows.filter(row => row.done_at), 'done_at'),
            ])
            return {undone, done}
        },
        // 设置或取消（remind 为空）某个成员的待办提醒；自己的同步到会话顶部的待办条
        'msg.todoRemind': async ({session, id, userid, remind}: {session: string, id: number, userid: number, remind?: unknown}) => {
            const message = sessionMsg(session, id)
            const target = Number(userid)
            const result = await setTodoRemind(message.id, target, remindAt(remind))
            const messages = useMessageStore()
            const mine = target === useUserStore().userId ? messages.todos.find(item => item.msg_id === message.id && Number(item['userid']) === target) : undefined
            if (mine) {
                messages.saveTodos([{...mine, remind_at: result.remindAt}])
            }
            return {msg: result.msg, time: serverTimeToMs(result.remindAt)}
        },

        'dialog.voteCreate': ({session, text, list, multiple, anonymous}: {session: string, text: string, list: unknown, multiple?: boolean, anonymous?: boolean}) =>
            postCard('dialog/msg/vote', requireSession(session), {text, list, uuid: '', multiple: multiple ? 1 : 0, anonymous: anonymous ? 1 : 0}, false),
        // type：vote 投票、again 再次发送（发出一条新投票）、finish 结束
        'msg.vote': ({session, id, type, vote}: {session: string, id: number, type: string, vote?: unknown}) => {
            const message = sessionMsg(session, id)
            return postCard('dialog/msg/vote', requireSession(session), {uuid: message.msg?.uuid, vote: Array.isArray(vote) ? vote : [], type}, type !== 'again')
        },
        // id 为空是发起新接龙：只给当前用户的昵称
        'msg.wordChainList': ({session, id}: {session: string, id?: number}) => {
            const nickname = useUserStore().info.nickname ?? ''
            if (!id) {
                return {text: '', list: [], nickname}
            }
            const message = sessionMsg(session, id)
            return {text: String(message.msg?.text ?? ''), list: mergedChainList(message), nickname}
        },
        'msg.wordChainSend': ({session, id, text, list}: {session: string, id?: number, text: string, list: unknown}) =>
            postCard('dialog/msg/wordchain', requireSession(session), {text, list, uuid: id ? sessionMsg(session, id).msg?.uuid : ''}, false),
        // 勾选文本里的待办（后端只允许发送人）
        'msg.checked': ({session, id, index, checked}: {session: string, id: number, index: number, checked: boolean}) =>
            postCard('dialog/msg/checked', requireSession(session), {msg_id: sessionMsg(session, id).id, index, checked: checked ? 1 : 0}, true),
        // 长文全文：气泡里只有开头，全文存在文件里
        'msg.longDetail': async ({id}: {id: number}) => {
            const {data} = await get<{content?: {type?: string, content?: string}}>('dialog/msg/detail', {msg_id: Number(id)})
            return {blocks: longTextBlocks(data.content ?? {}, useUserStore().userId), language: appLanguage()}
        },
        // 合并转发的原消息：只读，可能来自其他会话，不进缓存
        'msg.mergeDetail': async ({id}: {id: number}) => {
            const {data} = await get<{msgs?: DialogMessage[]}>('dialog/msg/mergedetail', {msg_id: Number(id)})
            const userId = useUserStore().userId
            const msgs = (data.msgs ?? []).map(message => ({
                id: message.id,
                userid: message.userid,
                createdAt: serverTimeToMs(message.created_at),
                body: msgContent(message, userId).body,
            }))
            const ids = [...new Set(msgs.flatMap(message => [message.userid, ...msgRefUserids({body: message.body, reply: null, forward: null})]))]
            return {msgs, users: await listUsers(ids.filter(item => item > 0)), language: appLanguage()}
        },
        // 会议消息里的会议（麦克风、摄像头由原生弹窗选好），进入会议后返回
        'msg.meetingJoin': ({session, id, tracks}: {session: string, id: number, tracks?: unknown}) => {
            const {msg} = sessionMsg(session, id)
            return nativeMeetingJoin({meetingid: msg?.meetingid, tracks, name: String(msg?.name ?? '')})
        },
        // 按会议频道 ID 加入（快捷菜单「加入会议」）
        'dialog.meetingJoin': ({session, meetingid, tracks}: {session: string, meetingid?: unknown, tracks?: unknown}) => {
            requireSession(session)
            return nativeMeetingJoin({meetingid, tracks})
        },
        // 新会议（主题、邀请成员、麦克风、摄像头由原生弹窗填好）
        'dialog.meetingStart': ({session, name, userids, tracks}: {session: string, name?: unknown, userids?: unknown, tracks?: unknown}) => {
            requireSession(session)
            return nativeMeetingStart({name, userids, tracks})
        },
    }
}
