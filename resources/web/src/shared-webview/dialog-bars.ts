/**
 * App 原生会话页的导航栏与条状区域：置顶、待办、快捷消息、标签、在线状态，以及已读名单、回应名单（见 bridge.md「会话信息」）
 * - 条状区域的数据并入 toNativeDialog，随会话推送
 * - 定位签到不占着请求：选点不限时，发出的消息经 dialog.update 推送，出错经 dialog.notice 提示（网页弹窗在原生页下面看不到）
 */
import {ApiError, get} from '@/api/client'
import {pickCheckinPlace} from '@/checkin/map-picker'
import {openDialogUser} from '@/dialog/open'
import {checkinPoint, quickMsgHtml, quickMsgs} from '@/dialog/quick-msgs'
import {useMessageStore} from '@/dialog/messages'
import {dialogNum, dialogTags, isAiBotDialog} from '@/dialog/rules'
import {postLocation, postText, saveSent} from '@/dialog/sending'
import {useDialogStore} from '@/dialog/store'
import {doneTodo} from '@/dialog/todo'
import {toggleTop} from '@/dialog/top'
import type {Dialog, DialogMessage} from '@/dialog/types'
import {$L} from '@/i18n'
import {socketState} from '@/realtime/socket'
import {serverTimeToMs} from '@/system/server-time'
import {useUserBasicStore} from '@/user/basic'
import {onlineText} from '@/user/online'
import {useUserStore} from '@/user/store'
import {invalidParams, requireSession, sessionMsg, MSG_TYPES, type DialogSession} from './dialog-session'
import {descText} from './msg-body'
import {shellEmit} from './shell'
import {toNativeUser, type NativeUser} from './user'

function topInfo(dialog: Dialog) {
    const top = dialog.top_msg_id ? useMessageStore().tops.find(item => item.id === dialog.top_msg_id) : undefined
    return top ? {id: top.id, userid: top.userid, text: descText(top), byUserid: Number(dialog.top_userid) || 0} : null
}

function todoList(dialog: Dialog) {
    if (!dialog.todo_num) {
        return []
    }
    return useMessageStore().todos
        .filter(item => !item.done_at && item.dialog_id === dialog.id)
        .sort((a, b) => b.id - a.id)
        .map(item => ({
            id: item.id,
            msgId: item.msg_id,
            text: descText(item.msg_data),
            remindAt: serverTimeToMs(item['remind_at'] as string | null | undefined),
        }))
}

/** 其他会话的未读总数（返回键旁显示） */
function otherUnread(dialogId: number): string {
    const num = useDialogStore().dialogs.reduce((sum, item) => item.id === dialogId ? sum : sum + dialogNum(item), 0)
    return num <= 0 ? '' : num > 999 ? '999+' : String(num)
}

/** 标题旁的标签：tone 决定颜色 */
function nativeTags(dialog: Dialog) {
    const tags = dialogTags(dialog).map(({type, text}) => ({text: $L(text), tone: type}))
    const kind = dialog.type === 'group'
        ? {all: '全员', department: '部门'}[dialog.group_type ?? '']
        : dialog.bot ? (isAiBotDialog(dialog) ? 'AI 员工' : '机器人') : undefined
    return kind ? [{text: $L(kind), tone: 'default'}, ...tags] : tags
}

/** 单聊对方的在线状态，机器人不显示 */
function onlineState(dialog: Dialog) {
    const peer = dialog.type === 'user' && !dialog.bot ? dialog.dialog_user?.userid ?? 0 : 0
    const user = peer ? useUserBasicStore().users.get(peer) : undefined
    return user ? onlineText(user, useUserStore().userId) : null
}

/** 快捷消息只给普通指令（~ 开头的 AI 指令在原生导航栏里） */
export function dialogBars(dialog: Dialog) {
    return {
        top: topInfo(dialog),
        todos: todoList(dialog),
        quicks: quickMsgs(dialog).filter(item => !item.key.startsWith('~')).map(({key, label}) => ({key, label})),
        // 标题下可筛选的消息类型（会话里有这类消息才出现）
        msgTypes: MSG_TYPES.filter(type => dialog[`has_${type}`]),
        otherUnread: otherUnread(dialog.id),
        tags: nativeTags(dialog),
        online: onlineState(dialog),
        connecting: !socketState.connected,
    }
}

/** 单聊对方的资料（在线状态靠它），打开会话时刷新一次 */
export function refreshPeer(dialog: Dialog | undefined): void {
    const peer = dialog?.type === 'user' ? dialog.dialog_user?.userid ?? 0 : 0
    if (peer > 0) {
        useUserBasicStore().request(peer)
    }
}

/** 条状区域要显示名字的用户 */
export function barUserids({top}: ReturnType<typeof dialogBars>): number[] {
    return top ? [top.userid, top.byUserid] : []
}

/** 名单用的用户资料：按原顺序，本地没有的先取回，取不到的留空 */
export async function listUsers(userids: readonly number[]): Promise<NativeUser[]> {
    const basics = useUserBasicStore()
    await Promise.all(userids.map(userid => basics.load(userid)))
    return userids.map(userid => toNativeUser(userid) ?? {userid, nickname: '', userimg: '', bot: false})
}

function notice(session: string, message: string) {
    shellEmit('dialog.notice', {session, message})
}

/** 定位签到：打开地图选点，选中后发送位置 */
async function checkin(session: string, dialogId: number, config: Parameters<typeof checkinPoint>[0]) {
    const point = checkinPoint(config)
    if (!point) {
        notice(session, $L('参数错误'))
        return
    }
    const place = await pickCheckinPlace(point, message => notice(session, message))
    try {
        saveSent(await postLocation(dialogId, point.type, place), false)
    } catch (error) {
        if (!(error instanceof ApiError && error.handled)) {
            notice(session, error instanceof Error && error.message ? error.message : $L('发送失败'))
        }
    }
}

type AfterSent = (state: DialogSession, message: DialogMessage, isUpdate: boolean) => unknown

export function dialogBarHandlers(afterSent: AfterSent) {
    return {
        'msg.top': async ({session, id}: {session: string, id: number}) => {
            await toggleTop(sessionMsg(session, id))
            return true
        },
        'dialog.todoDone': async ({session, id}: {session: string, id: number}) => {
            const {dialogId} = requireSession(session)
            await doneTodo(dialogId, Number(id))
            return true
        },
        // 自己消息的已读、未读名单（不含自己）
        'msg.readList': async ({session, id}: {session: string, id: number}) => {
            const message = sessionMsg(session, id)
            const {data} = await get<{userid: number, read_at?: string | null}[]>('dialog/msg/readlist', {msg_id: message.id})
            const self = useUserStore().userId
            const others = (Array.isArray(data) ? data : []).filter(item => item.userid !== self)
            const [read, unread] = await Promise.all([
                listUsers(others.filter(item => item.read_at).map(item => item.userid)),
                listUsers(others.filter(item => !item.read_at).map(item => item.userid)),
            ])
            return {read, unread}
        },
        'msg.reactionUsers': ({session, id, symbol}: {session: string, id: number, symbol: string}) => {
            const message = sessionMsg(session, id)
            const item = (Array.isArray(message.emoji) ? message.emoji as {symbol: string, userids?: number[]}[] : []).find(emoji => emoji.symbol === symbol)
            return listUsers(item?.userids ?? [])
        },
        'dialog.openUser': async ({userid}: {userid: number}) => {
            await openDialogUser(Number(userid))
            return true
        },
        // 会议的新建、加入由原生会议弹窗处理，不经这里
        'dialog.quick': async ({session, key}: {session: string, key: string}) => {
            const state = requireSession(session)
            const item = quickMsgs(useDialogStore().find(state.dialogId)).find(quick => quick.key === key)
            if (!item) {
                invalidParams()
            }
            if (key === 'locat-checkin') {
                void checkin(state.session, state.dialogId, item.config)
                return {}
            }
            const message = await postText({dialogId: state.dialogId, text: quickMsgHtml(item), md: false, silence: false})
            return afterSent(state, message, false)
        },
    }
}
