/**
 * 团队管理的数据与规则：部门（树、头像、上级可选范围、保存）、成员（筛选、标签、部门列、行操作确认文案、编辑保存）
 */
import {get, post} from '@/api/client'
import {$L} from '@/i18n'
import type {DateShortcut} from '@/ui/date'
import type {DropdownOption} from '@/ui/dropdown'
import {serverNow} from '@/system/server-time'
import type {ImageValue} from '@/upload/image'
import {type Department, type DepartmentNode, departmentTree} from '@/user/department'

// ---------- 部门 ----------

export interface TeamDepartment extends Department {
    owner_userid: number
    deputy_userids: number[]
    dialog_id: number
}

export type TeamDepartmentNode = DepartmentNode<TeamDepartment>

/** 部门最多 3 层（顶层为 0） */
const MAX_DEPTH = 2
/** 部门管理员最多几个 */
export const MAX_DEPUTIES = 20
/** 成员最多加入几个部门 */
export const MAX_USER_DEPARTMENTS = 10

export async function loadDepartments(): Promise<TeamDepartmentNode[]> {
    const {data} = await get<TeamDepartment[]>('users/department/list')
    return departmentTree((Array.isArray(data) ? data : []).map(item => ({
        ...item,
        owner_userid: Number(item.owner_userid) || 0,
        deputy_userids: Array.isArray(item.deputy_userids) ? item.deputy_userids : [],
        dialog_id: Number(item.dialog_id) || 0,
    })))
}

export const canAddChild = (node: TeamDepartmentNode) => node.depth < MAX_DEPTH

/** 上级部门不可选：第 3 层（再往下超出层数）、自己、自己的直接下级 */
export function parentDisabled(node: TeamDepartmentNode, editingId: number): boolean {
    return node.depth >= MAX_DEPTH || (editingId > 0 && (node.id === editingId || node.parent_id === editingId))
}

/** 部门栏的头像：负责人；没有时用第一个部门管理员。more 为头像之外的管理员数 */
export function departmentAvatar(node: TeamDepartment): {userid: number, owner: boolean, more: number} {
    const deputies = node.deputy_userids
    if (node.owner_userid > 0) {
        return {userid: node.owner_userid, owner: true, more: deputies.length}
    }
    if (deputies.length > 0) {
        return {userid: deputies[0]!, owner: false, more: deputies.length - 1}
    }
    return {userid: 0, owner: false, more: 0}
}

export type DepartmentForm = {
    id: number
    name: string
    parent_id: number
    owner_userid: number[]
    deputy_userids: number[]
    /** 更换负责人时保留原负责人为普通成员（不退出部门和群） */
    keep_old_owner: boolean
    /** 罢免管理员时保留被移除管理员为普通成员（不退出部门和群） */
    keep_removed_deputies: boolean
    dialog_group: 'new' | 'use'
    dialog_useid: number | ''
}

export function departmentForm(node?: Partial<TeamDepartment>): DepartmentForm {
    return {
        id: node?.id ?? 0,
        name: node?.name ?? '',
        parent_id: node?.parent_id ?? 0,
        owner_userid: node?.owner_userid ? [node.owner_userid] : [],
        deputy_userids: [...node?.deputy_userids ?? []],
        keep_old_owner: true,
        keep_removed_deputies: true,
        dialog_group: 'new',
        dialog_useid: '',
    }
}

export function diffIds(before: readonly number[], after: readonly number[]): {add: number[], del: number[]} {
    return {
        add: after.filter(id => !before.includes(id)),
        del: before.filter(id => !after.includes(id)),
    }
}

/**
 * 保存部门：先存基本信息（新建时后端返回新部门 id），再把部门管理员的增减逐个提交
 * 返回保存的提示和部门管理员同步失败的原因（没有则为空数组）
 */
export async function saveDepartment(form: DepartmentForm, oldDeputies: readonly number[]): Promise<{msg: string, errors: string[]}> {
    const {data, msg} = await post<{id: number}>('users/department/add', {
        id: form.id,
        name: form.name,
        parent_id: form.parent_id,
        owner_userid: form.owner_userid[0] ?? 0,
        ...form.id === 0
            ? {dialog_group: form.dialog_group, dialog_useid: form.dialog_useid}
            : {keep_old_owner: form.keep_old_owner ? 1 : 0},
    })
    const id = form.id || Number(data?.id) || 0
    const {add, del} = diffIds(oldDeputies, form.deputy_userids)
    const keepMember = form.keep_removed_deputies ? 1 : 0
    const results = await Promise.allSettled([
        ...add.map(userid => post('users/department/adddeputy', {id, userid})),
        ...del.map(userid => post('users/department/deldeputy', {id, userid, keep_member: keepMember})),
    ])
    const errors = results.flatMap(result => result.status === 'rejected' ? [errorText(result.reason)] : [])
    return {msg, errors}
}

function errorText(error: unknown): string {
    return error instanceof Error && error.message ? error.message : $L('部门管理员同步失败')
}

export interface DialogGroupOption {
    id: number
    name: string
    owner_id: number
}

export async function searchUserGroups(key: string): Promise<DialogGroupOption[]> {
    const {data} = await get<{list: DialogGroupOption[]}>('dialog/group/searchuser', {key})
    return data?.list ?? []
}

// ---------- 成员 ----------

export interface CheckinMac {
    mac: string
    remark: string
}

export interface TeamUser {
    userid: number
    email: string
    email_verity: number | boolean
    identity: string[]
    tel: string | null
    nickname: string
    nickname_original: string | null
    profession: string | null
    department: number[]
    line_at: string | null
    disable_at: string | null
    is_principal?: number
    checkin_face?: string
    checkin_macs?: CheckinMac[]
}

export type TeamFilter = {
    key: string
    identity: '' | 'admin' | 'noadmin' | 'temp' | 'notemp'
    disable: '' | 'yes' | 'all'
    email_verity: '' | 'yes' | 'no'
    checkin_face: '' | 'yes' | 'no'
    checkin_mac: string
}

export const emptyFilter = (): TeamFilter => ({key: '', identity: '', disable: '', email_verity: '', checkin_face: '', checkin_mac: ''})

/** 签到模式用人脸、MAC 筛选，否则用邮箱认证 */
const MODE_FIELDS = {
    checkin: ['checkin_face', 'checkin_mac'],
    normal: ['email_verity'],
} as const

/** users/lists 的 keys：去掉空值和不属于当前模式的项；选了部门时带上（-1 为不限） */
export function filterKeys(filter: TeamFilter, checkinMode: boolean, department: number): Record<string, string | number> {
    const skip: readonly string[] = checkinMode ? MODE_FIELDS.normal : MODE_FIELDS.checkin
    const keys: Record<string, string | number> = {}
    for (const [key, value] of Object.entries(filter)) {
        if (value !== '' && !skip.includes(key)) {
            keys[key] = value
        }
    }
    if (department > -1) {
        keys['department'] = department
    }
    return keys
}

export const hasIdentity = (user: TeamUser, identity: string) => user.identity.includes(identity)

/** 确认框里的"ID:x, 昵称" */
export const userLabel = (user: Pick<TeamUser, 'userid' | 'nickname'>) => `ID:${user.userid}, ${user.nickname}`

export type ConfirmOperation = 'setadmin' | 'clearadmin' | 'settemp' | 'cleartemp' | 'setverity' | 'clearverity' | 'cleardisable'

export function operationConfirm(type: ConfirmOperation, label: string): string {
    switch (type) {
        case 'setadmin':
            return $L('你确定将【(*)】设为管理员吗？', label)
        case 'clearadmin':
            return $L('你确定取消【(*)】管理员身份吗？', label)
        case 'settemp':
            return $L('你确定将【(*)】设为临时帐号吗？（注：临时帐号限制请查看系统设置）', label)
        case 'cleartemp':
            return $L('你确定取消【(*)】临时身份吗？', label)
        case 'setverity':
            return $L('你确定将【(*)】的邮箱标记为已认证吗？', label)
        case 'clearverity':
            return $L('你确定将【(*)】的邮箱标记为未认证吗？', label)
        case 'cleardisable':
            return $L('你确定恢复已离职帐号【(*)】吗？（注：此操作仅恢复帐号状态，无法恢复操作离职时移交的数据）', label)
    }
}

/** 成员行的操作菜单 */
export function userMenuItems(user: TeamUser): DropdownOption[] {
    const disabled = hasIdentity(user, 'disable')
    return [
        {label: $L('打开会话窗口'), command: 'dialog'},
        hasIdentity(user, 'admin')
            ? {label: $L('取消管理员'), command: 'clearadmin', divided: true}
            : {label: $L('设为管理员'), command: 'setadmin', divided: true},
        hasIdentity(user, 'temp')
            ? {label: $L('取消临时身份'), command: 'cleartemp'}
            : {label: $L('设为临时帐号'), command: 'settemp'},
        user.email_verity
            ? {label: $L('标记邮箱为未认证'), command: 'clearverity'}
            : {label: $L('标记邮箱为已认证'), command: 'setverity'},
        {label: $L('编辑用户信息'), command: 'edit', divided: true},
        disabled
            ? {label: $L('恢复帐号（已离职）'), command: 'cleardisable', divided: true, danger: true}
            : {label: $L('操作离职'), command: 'setdisable', divided: true, danger: true},
        {label: $L('删除'), command: 'delete', danger: true},
    ]
}

/** 成员所在的部门（按 ID 升序），部门列表里找不到的忽略 */
export function userDepartments(user: TeamUser, nodes: readonly TeamDepartmentNode[]): TeamDepartmentNode[] {
    return nodes.filter(node => user.department.includes(node.id)).sort((a, b) => a.id - b.id)
}

export const macText = ({mac, remark}: CheckinMac) => remark ? `${mac} (${remark})` : mac

/** 离职时间的快捷项：今天 12、17、18、19 点和现在（按服务器时间；选出的时刻按服务器时区提交） */
export function disableShortcuts(): DateShortcut[] {
    return [
        ...[12, 17, 18, 19].map(hour => ({text: `${hour}:00`, value: () => serverNow().startOf('day').hour(hour).toDate()})),
        {text: $L('现在'), value: () => serverNow().toDate()},
    ]
}

// ---------- 编辑 / 创建用户 ----------

/** 成员所在且担任负责人或部门管理员的部门 ID（编辑用户信息时禁止移出） */
export function managedDepartmentIds(userid: number, nodes: readonly TeamDepartmentNode[]): number[] {
    return nodes
        .filter(node => node.owner_userid === userid || node.deputy_userids.includes(userid))
        .map(node => node.id)
}

export type UserEditForm = {
    nickname: string
    tel: string
    profession: string
    email: string
    password: string
    changepass: boolean
    department: number[]
    introduction: string
    faceimg: ImageValue[]
    checkin_macs: CheckinMac[]
}

const emptyMac = (): CheckinMac => ({mac: '', remark: ''})

export function userEditForm(user: TeamUser): UserEditForm {
    const face = user.checkin_face ?? ''
    const macs = user.checkin_macs ?? []
    return {
        nickname: user.nickname_original ?? '',
        tel: user.tel ?? '',
        profession: user.profession ?? '',
        email: user.email,
        password: '',
        changepass: true,
        department: user.department.map(Number),
        introduction: '',
        faceimg: face ? [{url: face, path: face, thumb: face}] : [],
        checkin_macs: macs.length > 0 ? macs.map(item => ({...item})) : [emptyMac()],
    }
}

/** 删掉一行 MAC，删空时补一行空的 */
export function removeMac(macs: CheckinMac[], index: number): CheckinMac[] {
    const next = macs.filter((_, i) => i !== index)
    return next.length > 0 ? next : [emptyMac()]
}

export const addMac = (macs: CheckinMac[]): CheckinMac[] => [...macs, emptyMac()]

/**
 * users/operation（type department）的参数：部门总是带上，其余只带变化的字段
 * introduction 为载入时的简介，没载入成功（null）时不提交简介，免得清空
 */
export function userEditPayload(user: TeamUser, form: UserEditForm, introduction: string | null): Record<string, unknown> {
    const data: Record<string, unknown> = {userid: user.userid, type: 'department', department: form.department}
    const changed = (key: 'nickname' | 'tel' | 'profession' | 'email', before: string | null) => {
        if (form[key] !== (before ?? '')) {
            data[key] = form[key]
        }
    }
    changed('nickname', user.nickname_original)
    changed('tel', user.tel)
    changed('profession', user.profession)
    changed('email', user.email)
    if (form.password) {
        data['password'] = form.password
        data['changepass'] = form.changepass ? 1 : 0
    }
    if (introduction !== null && form.introduction !== introduction) {
        data['introduction'] = form.introduction
    }
    return data
}

/** 保存编辑：基本信息 → 签到模式下人脸（有变化时）和 MAC 列表（去掉空行） */
export async function saveTeamUser(user: TeamUser, form: UserEditForm, introduction: string | null, checkinMode: boolean): Promise<void> {
    await post('users/operation', userEditPayload(user, form, introduction))
    if (!checkinMode) {
        return
    }
    const face = form.faceimg[0]?.url ?? ''
    if (face !== (user.checkin_face ?? '')) {
        await post('users/operation', {userid: user.userid, type: 'checkin_face', checkin_face: face})
    }
    await post('users/operation', {
        userid: user.userid,
        type: 'checkin_macs',
        checkin_macs: form.checkin_macs.filter(item => item.mac.trim()),
    })
}
