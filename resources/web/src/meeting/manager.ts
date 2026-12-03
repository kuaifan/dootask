/**
 * 会议流程：新会议 / 加入会议表单、进入会议、邀请、离开，以及 App 原生会议的事件
 * - 进会三条路：App 交给原生会议页（startMeeting）；Electron（非分享链接）开独立窗口 meeting-window；其余网页内用 Agora
 * - 带 sharekey 的访客（/meeting/:id/:sharekey）没登录时，所有请求头带 sharekey（见 sharekey.ts）
 * - App 共享 WebView 竖屏里新会议（不在会话里发起的）、加入会议改开原生弹窗（shared-webview/user.ts）
 * - startMeeting 不弹表单直接进会，结果以返回值给调用方（App 原生会话页已填好表单时用）
 */
import {nextTick, reactive} from 'vue'
import {ApiError, get, post} from '@/api/client'
import {showSpinner, hideSpinner} from '@/app/status'
import {openWindow} from '@/app/open'
import {copyText} from '@/app/copy'
import {useMessageStore} from '@/dialog/messages'
import {useDialogStore} from '@/dialog/store'
import type {DialogMessage} from '@/dialog/types'
import {$L, languageName} from '@/i18n'
import {appSend, setAppCallback} from '@/platform/app'
import {electronInvoke, electronSend} from '@/platform/electron'
import {env, isApp, isElectron} from '@/platform/env'
import {apiUrl} from '@/platform/url'
import {openNativeMeeting, openNativeMeetingJoin} from '@/shared-webview/user'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {isGroupKey, type SelectKey} from '@/user/select/items'
import {useUserStore} from '@/user/store'
import {agoraErrorCode, loadAgora, type MediaType} from './agora'
import {agoraErrorMessage} from './agora-errors'
import {callState, joinCall, leaveCall} from './call'
import {setMeetingSharekey} from './sharekey'
import {meetingUserid} from './uid'

export interface MeetingForm {
    type: 'create' | 'join'
    /** 会议主题（新会议选填；加入时由消息卡片带入，只读） */
    name: string
    meetingid: string
    /** 频道 ID 只读（链接、消息卡片带入） */
    meetingdisabled: boolean
    userids: SelectKey[]
    tracks: MediaType[]
    sharekey: string
    /** 访客姓名、头像（带 sharekey 时） */
    username: string
    userimg: string
}

interface OpenResult {
    name: string
    meetingid: string
    appid: string
    channel: string
    token: string
    uid: number
    nickname: string
    userimg: string
    sharelink?: string
    msgs?: DialogMessage[]
}

export const meetingState = reactive({
    form: blankForm('create'),
    formOpen: false,
    /** 表单按钮的加载计数 */
    loading: 0,
    inviteOpen: false,
    /** 最小化成悬浮球 */
    mini: false,
    /** App 原生会议是否在会中（__onMeetingEvent status 回报） */
    appMeetingShow: false,
})

function blankForm(type: MeetingForm['type']): MeetingForm {
    return {type, name: '', meetingid: '', meetingdisabled: false, userids: [], tracks: ['audio'], sharekey: '', username: '', userimg: ''}
}

/** 换表单都经这里，同步请求头用的 sharekey */
function setForm(form: MeetingForm) {
    meetingState.form = form
    setMeetingSharekey(form.sharekey)
}

function errorText(error: unknown): string {
    if (error instanceof ApiError) {
        return error.message
    }
    return error instanceof Error ? error.message : String(error ?? '')
}

function userids(keys: SelectKey[]): number[] {
    return keys.filter((key): key is number => !isGroupKey(key))
}

function withSelf(keys: SelectKey[]): SelectKey[] {
    const self = useUserStore().userId
    return self > 0 && !keys.includes(self) ? [...keys, self] : keys
}

const busyText = () => $L('正在会议中，无法进入其他会议室')

/**
 * 网页内正在通话时不换表单（标题、邀请用的频道 ID、sharekey 都在表单里），提示后把会议窗口展开
 * - App、Electron 的会议在原生页 / 子窗口，表单可以随便换，进会时再拦
 */
function busyInPage(silent = false): boolean {
    if (!callState.active) {
        return false
    }
    if (!silent) {
        // 会议窗口下一轮才展开入栈，提示框等它之后再弹，才压得住
        meetingState.mini = false
        void nextTick(() => dialog.warning({content: busyText()}))
    }
    return true
}

/** 新会议表单；从会话发起时填入会话成员（不含机器人） */
export function openCreate(options: {userids?: number[], dialogId?: number} = {}): void {
    if (busyInPage() || (!options.dialogId && openNativeMeeting(options.userids))) {
        return
    }
    setForm({...blankForm('create'), userids: withSelf(options.userids ?? [])})
    meetingState.formOpen = true
    const {dialogId} = options
    if (dialogId && dialogId > 0) {
        meetingState.loading++
        get<{userid: number, bot?: number | boolean}[]>('dialog/user', {dialog_id: dialogId}).then(({data}) => {
            if (meetingState.form.type === 'create') {
                meetingState.form.userids = withSelf(data.filter(item => !item.bot).map(item => item.userid))
            }
        }).catch(error => console.warn('[meeting] dialog/user', error)).finally(() => {
            meetingState.loading--
        })
    }
}

/** 加入会议表单；带频道 ID 时只读 */
export function openJoin(options: {meetingid?: string, name?: string} = {}): void {
    if (busyInPage() || openNativeMeetingJoin(options.meetingid)) {
        return
    }
    setForm({
        ...blankForm('join'),
        name: options.name ?? '',
        meetingid: options.meetingid ?? '',
        meetingdisabled: !!options.meetingid,
    })
    meetingState.formOpen = true
}

export interface GuestParams {
    meetingid: string
    sharekey: string
    nickname: string
    avatar: string
    audio: boolean
    video: boolean
    /** direct：不显示表单直接进会（Electron 会议子窗口） */
    direct: boolean
}

/** /meeting 路由：分享链接访客、Electron 会议子窗口 */
export function openGuest(params: GuestParams): void {
    const tracks: MediaType[] = ['audio']
    if (params.video) {
        tracks.push('video')
    }
    setForm({
        ...blankForm('join'),
        meetingid: params.meetingid,
        meetingdisabled: true,
        sharekey: params.sharekey,
        username: params.nickname,
        userimg: params.avatar,
        tracks: params.audio || !params.direct ? tracks : tracks.filter(type => type !== 'audio'),
    })
    if (params.direct) {
        void enterMeeting({direct: true})
    } else {
        meetingState.formOpen = true
    }
}

async function inMeeting(): Promise<boolean> {
    if (isApp) {
        return meetingState.appMeetingShow
    }
    if (isElectron) {
        const meetingWindow = await electronInvoke<{id: number} | null>('getChildWindow', 'meeting-window')
        if (!meetingWindow) {
            return false
        }
        const current = await electronInvoke<{id: number} | null>('getChildWindow', null)
        return current?.id !== meetingWindow.id
    }
    return callState.active
}

/** 进会失败、离开会议后：Electron 会议子窗口关掉；分享链接访客回到加入表单 */
async function afterLeave() {
    await leaveCall()
    meetingState.mini = false
    if (env.isSubWindow) {
        electronSend('windowDestroy')
    } else if (meetingState.form.sharekey) {
        meetingState.formOpen = true
    }
}

function fail(content: string, silent: boolean, language = true): string {
    if (!silent) {
        void dialog.error({content: language ? $L(content) : content, onOk: () => void afterLeave()})
    }
    return content
}

/**
 * 拼出 Electron 独立会议窗口地址：会议页是本站路由，按当前服务器地址拼出同源地址，
 * 避免反代/开发环境下 APP_URL 域名不同导致 Electron 判成外站丢掉 preload
 */
export function meetingWindowUrl(
    link: string,
    data: Pick<OpenResult, 'nickname' | 'userimg'>,
    tracks: readonly MediaType[],
): string {
    const serverOrigin = apiUrl('../')
    const parsed = new URL(link, serverOrigin)
    const url = new URL(parsed.pathname + parsed.search, serverOrigin)
    url.searchParams.set('type', 'direct')
    url.searchParams.set('nickname', data.nickname)
    url.searchParams.set('avatar', data.userimg)
    url.searchParams.set('audio', tracks.includes('audio') ? '1' : '0')
    url.searchParams.set('video', tracks.includes('video') ? '1' : '0')
    return url.href
}

/**
 * 按当前表单进会；返回错误信息（成功为 null）
 * - direct：没有表单，用全局加载圈
 * - silent：不弹错误框（startMeeting 用）
 */
async function enterMeeting({direct = false, silent = false}: {direct?: boolean, silent?: boolean} = {}): Promise<string | null> {
    if (await inMeeting()) {
        const text = busyText()
        if (!silent) {
            void dialog.warning({content: text})
        }
        return text
    }
    const begin = () => direct ? showSpinner(0) : meetingState.loading++
    const end = () => direct ? hideSpinner() : meetingState.loading--
    const form = meetingState.form

    begin()
    let data: OpenResult
    try {
        data = (await post<OpenResult>('users/meeting/open', {
            type: form.type,
            name: form.name,
            meetingid: form.meetingid,
            userids: userids(form.userids),
            sharekey: form.sharekey,
            username: form.username,
            userimg: form.userimg,
        })).data
    } catch (error) {
        return fail(errorText(error) || $L('操作失败'), silent, false)
    } finally {
        end()
    }

    form.name = data.name
    form.meetingid = data.meetingid
    const sent = data.msgs ?? []
    useMessageStore().save(sent)
    sent.forEach(message => useDialogStore().updateLastMsg(message))

    if (isApp) {
        startAppMeeting(data, form)
        return null
    }

    if (isElectron && !form.sharekey) {
        begin()
        try {
            const {data: link} = await get<string>('users/meeting/link', {meetingid: data.meetingid})
            openWindow(meetingWindowUrl(link, data, form.tracks), {name: 'meeting-window', title: form.name, window: {}})
            meetingState.formOpen = false
            return null
        } catch (error) {
            return fail(errorText(error), silent, false)
        } finally {
            end()
        }
    }

    begin()
    try {
        const agora = await loadAgora().catch(() => null)
        if (!agora) {
            return fail('会议组件加载失败！', silent)
        }
        try {
            await joinCall(agora, data, form.tracks)
        } catch (error) {
            console.error('[meeting] join', error)
            return fail(agoraErrorMessage(agoraErrorCode(error), languageName) || $L('会议组件加载失败！'), silent, false)
        }
        meetingState.formOpen = false
        meetingState.mini = false
        return null
    } finally {
        end()
    }
}

/** 表单提交 */
export function submitForm(): Promise<string | null> {
    return enterMeeting()
}

/** 不弹表单直接进会，返回错误信息（成功为 null）；新会议自动带上自己 */
export async function startMeeting(form: Partial<MeetingForm> & {type: MeetingForm['type']}): Promise<string | null> {
    if (busyInPage(true)) {
        return busyText()
    }
    const next = {...blankForm(form.type), ...form}
    setForm({...next, userids: next.type === 'create' ? withSelf(next.userids) : next.userids})
    return enterMeeting({silent: true})
}

/** 离开会议（先确认） */
export function confirmLeave(): Promise<void> {
    return new Promise(resolve => {
        void dialog.confirm({
            content: $L('确定要离开会议吗？'),
            okType: 'danger',
            okText: $L('退出'),
            cancelText: $L('继续'),
            onOk: async () => {
                await afterLeave()
                resolve()
            },
            onCancel: () => resolve(),
        })
    })
}

/** 底部"邀请"：没登录的分享链接访客直接复制链接 */
export function openInvite(): void {
    if (meetingState.form.sharekey && !useUserStore().token) {
        void copyLink()
        return
    }
    meetingState.inviteOpen = true
}

/** 经会议机器人给这些人发会议卡片，存下发出的消息，返回服务端提示 */
export async function postInvitation(meetingid: string, ids: number[]): Promise<string> {
    const {data, msg} = await post<{msgs?: DialogMessage[]}>('users/meeting/invitation', {meetingid, userids: ids})
    const sent = data.msgs ?? []
    useMessageStore().save(sent)
    sent.forEach(message => useDialogStore().updateLastMsg(message))
    return msg
}

/** 会议邀请链接 */
export async function fetchMeetingLink(meetingid: string, sharekey = ''): Promise<string> {
    return (await get<string>('users/meeting/link', {meetingid, sharekey})).data
}

export async function sendInvitation(keys: SelectKey[]): Promise<boolean> {
    const ids = userids(keys)
    if (ids.length === 0) {
        void dialog.warning({content: $L('请选择邀请成员')})
        return false
    }
    try {
        toast.success(await postInvitation(meetingState.form.meetingid, ids))
        meetingState.inviteOpen = false
        return true
    } catch (error) {
        void dialog.error({content: errorText(error)})
        return false
    }
}

export async function copyLink(): Promise<void> {
    try {
        if (await copyText(await fetchMeetingLink(meetingState.form.meetingid, meetingState.form.sharekey), $L('已复制会议邀请链接'))) {
            meetingState.inviteOpen = false
        }
    } catch (error) {
        void dialog.error({content: errorText(error)})
    }
}

/* ---------------- App 原生会议 ---------------- */

const APP_LOADING_MAX = 10_000
let appLoadingTimer: ReturnType<typeof setTimeout> | undefined

function stopAppLoading() {
    if (appLoadingTimer) {
        clearTimeout(appLoadingTimer)
        appLoadingTimer = undefined
        hideSpinner()
    }
}

/** App：会议参数交给原生会议页，进会期间显示加载圈（原生回报 success / error 或 10 秒后收起） */
function startAppMeeting(data: OpenResult, form: MeetingForm) {
    stopAppLoading()
    showSpinner(0)
    appLoadingTimer = setTimeout(stopAppLoading, APP_LOADING_MAX)
    appSend('startMeeting', {
        meetingParams: {
            name: form.name,
            token: data.token,
            channel: data.channel,
            uuid: data.uid,
            appid: data.appid,
            avatar: data.userimg,
            username: data.nickname,
            video: form.tracks.includes('video'),
            audio: form.tracks.includes('audio'),
            meetingid: data.meetingid,
            sharelink: data.sharelink,
            alert: {
                title: $L('温馨提示'),
                message: $L('确定要离开会议吗？'),
                cancel: $L('继续'),
                confirm: $L('退出'),
            },
        },
    })
}

async function sendMeetingInfo(uuid: unknown) {
    const userid = meetingUserid(uuid)
    try {
        let info: {userimg?: string, nickname?: string} | undefined
        if (userid) {
            info = (await get<{userimg?: string, nickname?: string}[]>('users/basic', {userid})).data[0]
        } else {
            info = (await get<{userimg?: string, nickname?: string}>('users/meeting/tourist', {tourist_id: uuid})).data
        }
        appSend('updateMeetingInfo', {infos: {uuid, avatar: info?.userimg, username: info?.nickname}})
    } catch (error) {
        void dialog.error({content: errorText(error)})
    }
}

/** 原生会议页回报的事件 */
export function handleAppMeetingEvent(event: Record<string, unknown>): void {
    switch (event.act) {
        case 'getInfo':
            void sendMeetingInfo(event.uuid)
            break
        case 'success':
            stopAppLoading()
            meetingState.formOpen = false
            break
        case 'error':
            stopAppLoading()
            meetingState.formOpen = false
            meetingState.inviteOpen = false
            void dialog.error({content: $L('加入会议失败')})
            break
        case 'status':
            meetingState.appMeetingShow = !!event.status
            break
    }
}

export function setupAppMeeting(): () => void {
    return setAppCallback('__onMeetingEvent', event => {
        if (event && typeof event === 'object') {
            handleAppMeetingEvent(event)
        }
    })
}
