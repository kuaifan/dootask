/**
 * 选择会员的列表项与选择规则（纯函数）
 * - 选中值：成员为 userid，群组为 'd:会话ID'
 * - 来源：dept:部门ID（含下级部门）、proj:项目ID
 */
import type {Component} from 'vue'
import type {Dialog} from '@/dialog/types'
import {$L} from '@/i18n'
import {isAiBotUser} from '@/user/bot'
import {dayjs} from '@/utils/dayjs'
import {DEPT_COLORS, NO_DEPT_COLOR} from './colors'

export type GroupKey = `d:${number}`
export type SelectKey = number | GroupKey
export type SourceKey = `dept:${number}` | `proj:${number}`
/** 列表页：home（手机首页）、recent、all、depts、projs、users（指定名单）、scope（限定范围）、来源 */
export type ViewKey = 'home' | 'recent' | 'all' | 'depts' | 'projs' | 'users' | 'scope' | SourceKey

export interface UserRow {
    type: 'user'
    key: number
    name: string
    sub: string
    /** 姓名首字母 */
    az?: string
    search: string
}

export interface GroupRow {
    type: 'group'
    key: GroupKey
    name: string
    sub: string
    avatar: string
    groupType: string
    search: string
}

export interface SourceRow {
    type: 'source'
    key: SourceKey
    name: string
    sub: string
    count: number
    /** 来源里已选的人数 */
    badge: number
    icon: Component
    color: string
    level: number
}

export type PickRow = UserRow | GroupRow
export type Row = PickRow | SourceRow

export interface Section {
    id: string
    title: string
    items: Row[]
}

/** users/search 返回的成员（with_department 时带部门） */
export interface SearchUser {
    userid: number
    nickname?: string
    email?: string
    pinyin?: string
    profession?: string
    az?: string
    bot?: number | boolean
    department_info?: {id: number, name: string}[]
    [key: string]: unknown
}

export interface DepartmentData {
    /** 先序排好的部门树 */
    departments: {id: number, name: string, level: number, total_count: number}[]
    no_department_count: number
    total: number
}

export interface DepartmentItem {
    id: number
    name: string
    level: number
    count: number
    /** 自己和所有下级部门 */
    ids: number[]
    color: string
}

export const isGroupKey = (key: SelectKey): key is GroupKey => typeof key === 'string'

/** 部门树拍平（先序），每项带上含下级部门的 ID；有没部门的人时末尾追加"默认部门"（ID 0） */
export function flattenDepartments(data: DepartmentData, defaultName: string): DepartmentItem[] {
    const list = data.departments
    const items = list.map((dept, index) => {
        const ids = [dept.id]
        for (let i = index + 1; i < list.length && list[i]!.level > dept.level; i++) {
            ids.push(list[i]!.id)
        }
        return {id: dept.id, name: dept.name, level: dept.level, count: dept.total_count, ids, color: DEPT_COLORS[index % DEPT_COLORS.length]!}
    })
    if (data.no_department_count > 0) {
        items.push({id: 0, name: defaultName, level: 0, count: data.no_department_count, ids: [0], color: NO_DEPT_COLOR})
    }
    return items
}

export function userRow(user: SearchUser): UserRow {
    const name = user.nickname ?? ''
    return {
        type: 'user',
        key: user.userid,
        name,
        sub: (user.department_info ?? []).map(dept => dept.name).join(' · ') || user.profession || user.email || '',
        az: user.az,
        search: `${name} ${user.email ?? ''} ${user.pinyin ?? ''} ${user.profession ?? ''}`,
    }
}

export interface RecentOptions {
    hideAiBot: boolean
    onlyGroup: boolean
    showBot: boolean
    showDialog: boolean
}

const time = (value: string | null | undefined) => value ? dayjs(value).valueOf() || 0 : 0

/** 最近会话 / 联系人：置顶 → 待办数 → 最后消息时间；单聊为成员，群组为 'd:ID' */
export function recentRows(dialogs: readonly Dialog[], options: RecentOptions): PickRow[] {
    return dialogs.filter(dialog => {
        if (options.hideAiBot && dialog.type === 'user' && isAiBotUser(dialog)) {
            return false
        }
        if (options.onlyGroup && dialog.type !== 'group') {
            return false
        }
        if (dialog.name === undefined || dialog.dialog_delete === 1 || (!options.showBot && dialog.bot)) {
            return false
        }
        return options.showDialog || dialog.type === 'user'
    }).sort((a, b) => {
        if (a.top_at || b.top_at) {
            return time(b.top_at) - time(a.top_at)
        }
        if ((a.todo_num ?? 0) > 0 || (b.todo_num ?? 0) > 0) {
            return (b.todo_num ?? 0) - (a.todo_num ?? 0)
        }
        return time(b.last_at) - time(a.last_at)
    }).flatMap<PickRow>(dialog => {
        const name = dialog.name ?? ''
        if (dialog.type === 'user') {
            const userid = dialog.dialog_user?.userid
            if (!userid) {
                return []
            }
            return [{type: 'user', key: userid, name, sub: dialog.email ?? '', search: `${name} ${dialog.email ?? ''} ${dialog.pinyin ?? ''}`}]
        }
        return [{
            type: 'group',
            key: `d:${dialog.id}`,
            name,
            sub: $L('(*) 人', Number(dialog.people) || 0),
            avatar: dialog.avatar ?? '',
            groupType: dialog.group_type ?? '',
            search: `${name} ${dialog.pinyin ?? ''}`,
        }]
    })
}

/** 按首字母分组，非字母开头的归到最后的"#"（保持原顺序） */
export function letterSections(rows: readonly UserRow[]): Section[] {
    const groups: Section[] = []
    const others: Section = {id: 'az-#', title: '#', items: []}
    for (const row of rows) {
        const letter = row.az?.toUpperCase() ?? ''
        if (!/^[A-Z]$/.test(letter)) {
            others.items.push(row)
            continue
        }
        let group = groups.at(-1)
        if (group?.title !== letter) {
            group = {id: `az-${letter}`, title: letter, items: []}
            groups.push(group)
        }
        group.items.push(row)
    }
    return others.items.length > 0 ? [...groups, others] : groups
}

/** 本地搜索（不分大小写） */
export function matchRow(row: {search?: string, name: string}, key: string): boolean {
    return (row.search ?? row.name).toLowerCase().includes(key.toLowerCase())
}

/** 名字按关键词切成 [前, 命中, 后]，没命中时只有一段 */
export function highlightParts(text: string, key: string): string[] {
    const index = key ? text.toLowerCase().indexOf(key.toLowerCase()) : -1
    if (index < 0) {
        return [text]
    }
    return [text.slice(0, index), text.slice(index, index + key.length), text.slice(index + key.length)]
}

/** 选择会员弹窗的选项（行内选择器同样透传） */
export interface SelectOptions {
    title?: string
    placeholder?: string
    /** 最多选几个，0 为不限，1 为单选 */
    multipleMax?: number
    /** 已选里不能取消的 */
    uncancelable?: SelectKey[]
    /** 不能选的 */
    disabledChoice?: SelectKey[]
    /** 指定完整名单（本地过滤）；null 为远程 */
    users?: SearchUser[] | null
    projectId?: number
    noProjectId?: number
    dialogId?: number
    showBot?: boolean
    /** 包含离职成员 */
    showDisable?: boolean
    showSelectAll?: boolean
    /** 最近和搜索里带群组 */
    showDialog?: boolean
    /** 只选群组（最近会话里的群） */
    onlyGroup?: boolean
    /** 确定前调用：返回 false 或失败时不关、不改值（可返回 Promise，等待时确定按钮转圈） */
    beforeSubmit?: (keys: SelectKey[]) => boolean | void | Promise<boolean | void>
}

export interface SelectRules {
    uncancelable: readonly SelectKey[]
    disabled: readonly SelectKey[]
    /** 最多选几个，0 为不限；1 为单选（点别的直接替换） */
    max: number
}

export type SelectWarning = 'uncancelable' | 'max'

/** 点一项：已选的取消（不可取消的提示），禁选的忽略，单选替换，超过上限提示 */
export function toggleKey(selects: readonly SelectKey[], key: SelectKey, rules: SelectRules): {selects: SelectKey[], warning?: SelectWarning} {
    if (selects.includes(key)) {
        if (rules.uncancelable.includes(key)) {
            return {selects: [...selects], warning: 'uncancelable'}
        }
        return {selects: selects.filter(value => value !== key)}
    }
    if (rules.disabled.includes(key)) {
        return {selects: [...selects]}
    }
    if (rules.max === 1) {
        return {selects: [key]}
    }
    if (rules.max > 0 && selects.length >= rules.max) {
        return {selects: [...selects], warning: 'max'}
    }
    return {selects: [...selects, key]}
}

/** 全选按钮：pool 为列表里的项；全选中时取消（不可取消的留下），否则补齐，超过上限只加到上限并提示 */
export function toggleAll(selects: readonly SelectKey[], pool: readonly SelectKey[], rules: SelectRules): {selects: SelectKey[], warning?: SelectWarning} {
    const keys = pool.filter(key => !rules.disabled.includes(key))
    if (allSelected(selects, pool, rules)) {
        return {selects: selects.filter(key => !keys.includes(key) || rules.uncancelable.includes(key))}
    }
    const add = keys.filter(key => !selects.includes(key))
    if (rules.max > 0 && selects.length + add.length > rules.max) {
        return {selects: [...selects, ...add.slice(0, Math.max(0, rules.max - selects.length))], warning: 'max'}
    }
    return {selects: [...selects, ...add]}
}

/** 列表里能选的都选中了 */
export function allSelected(selects: readonly SelectKey[], pool: readonly SelectKey[], rules: Pick<SelectRules, 'disabled'>): boolean {
    const keys = pool.filter(key => !rules.disabled.includes(key))
    return keys.length > 0 && keys.every(key => selects.includes(key))
}

/** 能不能确定：打开时和现在都只有不可取消的项（没有任何变化可提交）时不能 */
export function canSubmit(selects: readonly SelectKey[], values: readonly SelectKey[], uncancelable: readonly SelectKey[]): boolean {
    return [...selects, ...values].some(key => !uncancelable.includes(key))
}

/** 拆成接口要的成员 ID 和会话 ID */
export function splitKeys(keys: readonly SelectKey[]): {userids: number[], dialogids: number[]} {
    return {
        userids: keys.filter((key): key is number => !isGroupKey(key)),
        dialogids: keys.filter(isGroupKey).map(key => Number(key.slice(2))),
    }
}
