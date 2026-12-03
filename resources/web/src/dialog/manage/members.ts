/**
 * 群成员管理（群组设置抽屉用）
 * - 成员列表 dialog/user（withUser 时带上成员资料），拉到后同步会话人数
 * - 添加 dialog/group/adduser、移出 dialog/group/deluser、任命 / 罢免管理员 dialog/group/adddeputy / deldeputy
 * - 成功后先改本地的 owner_id / deputy_ids，界面立即变化（随后到的 groupUpdate 推送是同样的数据）
 */
import {get, post} from '@/api/client'
import {useDialogStore} from '../store'
import type {Dialog} from '../types'

export interface GroupMember {
    userid: number
    /** 是机器人（服务端为 0 / 1 或机器人 ID） */
    bot?: number
    /** 加入时间 */
    created_at?: string
}

/** 带资料的成员（getuser=1） */
export interface GroupMemberUser extends GroupMember {
    nickname?: string
    userimg?: string
    email?: string
    pinyin?: string
    online?: boolean
    /** 不能 @ 的 AI 员工为 false */
    mentionable?: boolean
}

/** 群里的身份 */
export type MemberRole = 'owner' | 'deputy' | 'member'

export function deputyIds(dialog: Dialog): number[] {
    return dialog.deputy_ids ?? []
}

export function memberRole(dialog: Dialog, userid: number): MemberRole {
    if (userid === dialog.owner_id) {
        return 'owner'
    }
    return deputyIds(dialog).includes(userid) ? 'deputy' : 'member'
}

/** 群主 → 管理员 → 其他人，同一身份按加入时间 */
export function sortMembers<T extends GroupMember>(dialog: Dialog, members: T[]): T[] {
    const rank = {owner: 0, deputy: 1, member: 2}
    return [...members].sort((a, b) => {
        const diff = rank[memberRole(dialog, a.userid)] - rank[memberRole(dialog, b.userid)]
        return diff || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''))
    })
}

/** 能否添加成员：全员群仅系统管理员；其他群群主、管理员（没有群主的群所有人） */
export function canAddMember(dialog: Dialog, me: number, isAdmin: boolean): boolean {
    if (dialog.group_type === 'all') {
        return isAdmin
    }
    return !dialog.owner_id || memberRole(dialog, me) !== 'member'
}

/** 能否移出某人：群主可移出除自己外所有人；管理员不能移出群主和其他管理员 */
export function canKickMember(dialog: Dialog, me: number, userid: number): boolean {
    if (userid === me) {
        return false
    }
    const mine = memberRole(dialog, me)
    if (mine === 'owner') {
        return true
    }
    return mine === 'deputy' && memberRole(dialog, userid) === 'member'
}

async function fetchMembers<T extends GroupMember>(dialogId: number, withUser: boolean): Promise<T[]> {
    const {data} = await get<T[]>('dialog/user', withUser ? {dialog_id: dialogId, getuser: 1} : {dialog_id: dialogId})
    const list = Array.isArray(data) ? data : []
    const dialogs = useDialogStore()
    if (dialogs.find(dialogId)) {
        const bots = list.filter(item => item.bot).length
        dialogs.save({id: dialogId, people: list.length, people_user: list.length - bots, people_bot: bots})
    }
    return list
}

export function loadMembers(dialogId: number): Promise<GroupMember[]> {
    return fetchMembers(dialogId, false)
}

export function loadMemberUsers(dialogId: number): Promise<GroupMemberUser[]> {
    return fetchMembers(dialogId, true)
}

export async function addMembers(dialogId: number, userids: number[]): Promise<string> {
    const {msg} = await get('dialog/group/adduser', {dialog_id: dialogId, userids})
    return msg
}

export async function kickMember(dialogId: number, userid: number): Promise<string> {
    const {msg} = await get('dialog/group/deluser', {dialog_id: dialogId, userids: [userid]})
    const dialogs = useDialogStore()
    const dialog = dialogs.find(dialogId)
    if (dialog && deputyIds(dialog).includes(userid)) {
        dialogs.save({id: dialogId, deputy_ids: deputyIds(dialog).filter(id => id !== userid)})
    }
    return msg
}

export async function setDeputy(dialog: Dialog, userid: number, deputy: boolean): Promise<string> {
    const {msg} = await post(deputy ? 'dialog/group/adddeputy' : 'dialog/group/deldeputy', {dialog_id: dialog.id, userid})
    const ids = deputyIds(dialog).filter(id => id !== userid)
    useDialogStore().save({id: dialog.id, deputy_ids: deputy ? [...ids, userid] : ids})
    return msg
}

export async function transferOwner(dialog: Dialog, userid: number): Promise<string> {
    const {msg} = await get('dialog/group/transfer', {dialog_id: dialog.id, userid})
    useDialogStore().save({id: dialog.id, owner_id: userid, deputy_ids: deputyIds(dialog).filter(id => id !== userid)})
    return msg
}
