/**
 * App 原生会议弹窗填好后直接进会（会话页的会议卡片、快捷菜单，用户页的新会议 / 加入会议共用）
 * - 不弹网页表单：交给会议组件直接进会（打开原生会议页），失败时 reject 错误信息
 * - tracks 只认 audio / video；新会议的主题最多 50 字，自己总在邀请里（会议组件会带上）
 * - 原生会议页的「邀请」：经会议机器人发会议卡片、取邀请链接
 */
import {$L} from '@/i18n'
import type {MediaType} from '@/meeting/agora'
import {fetchMeetingLink, postInvitation, startMeeting, type MeetingForm} from '@/meeting/manager'
import {invalidParams} from './dialog-session'

const userIds = (value: unknown): number[] => Array.isArray(value) ? [...new Set(value.map(Number))].filter(id => id > 0) : []

function meetingTracks(tracks: unknown): MediaType[] {
    return Array.isArray(tracks) ? tracks.filter((item): item is MediaType => item === 'audio' || item === 'video') : []
}

async function enter(form: Partial<MeetingForm> & {type: MeetingForm['type']}): Promise<true> {
    const error = await startMeeting(form)
    if (error) {
        throw new Error(error)
    }
    return true
}

export function nativeMeetingStart({name, userids, tracks}: {name?: unknown, userids?: unknown, tracks?: unknown}): Promise<true> {
    return enter({type: 'create', name: String(name ?? '').trim().slice(0, 50), userids: userIds(userids), tracks: meetingTracks(tracks)})
}

export function nativeMeetingJoin({meetingid, tracks, name}: {meetingid?: unknown, tracks?: unknown, name?: string}): Promise<true> {
    const id = String(meetingid ?? '').trim()
    if (!id) {
        return Promise.reject(new Error($L('请输入会议频道ID')))
    }
    return enter({type: 'join', meetingid: id, meetingdisabled: !!name, name: name ?? '', tracks: meetingTracks(tracks)})
}

export function nativeMeetingInvite({meetingid, userids}: {meetingid?: unknown, userids?: unknown}): Promise<string> {
    const ids = userIds(userids)
    if (!meetingid || ids.length === 0) {
        invalidParams()
    }
    return postInvitation(String(meetingid), ids)
}

export function nativeMeetingLink({meetingid}: {meetingid?: unknown}): Promise<string> {
    if (!meetingid) {
        invalidParams()
    }
    return fetchMeetingLink(String(meetingid))
}
