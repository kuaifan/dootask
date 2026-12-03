/**
 * 提及列表的数据（@成员、#任务、~文件、%汇报、/快捷菜单），与旧版同样的分组和来源
 * - @：群成员（dialog/user，每个会话缓存 60 秒）；群主或无群主的群再加群外成员（users/search，最近单聊过的 5 人排前）；
 *   成员超过 2 人时第一项是「所有人」；任务还没有会话时（任务详情的输入框）群成员换成任务成员，同样加群外成员
 * - #：本项目任务、我负责的未完成任务、我协助的任务；有关键词时再搜全部项目补「其他任务」
 * - ~：文件搜索（不含文件夹）；%：我的汇报、收到的汇报
 * - /：提及、任务、文件、工作报告四个入口；机器人管理员或自己的机器人单聊，在行首时再加机器人命令
 * 要请求接口的结果按关键词缓存，输入停顿 300ms 才请求；load 先回缓存（有的话）再回新结果
 */
import {get} from '@/api/client'
import {$L} from '@/i18n'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import {useDialogStore} from '../store'
import type {Dialog} from '../types'
import type {MentionChar} from './mention'

export type SuggestChar = MentionChar | '/'

export interface MentionItem {
    id: string | number
    label: string
    /** 右侧灰字（任务已完成、斜杠菜单的字符 / 命令） */
    tip?: string
    /** 成员：显示头像 */
    userid?: number
    bot?: boolean
    /** 所有人 */
    all?: boolean
    /** 斜杠菜单：打开另一种提及 */
    open?: MentionChar
    /** 斜杠菜单：插入机器人命令 */
    command?: string
    /** 搜索匹配用的文字（默认 label） */
    search?: string
}

export interface MentionGroup {
    title?: string
    items: MentionItem[]
}

/** 任务还没有会话时：任务成员、所在项目 */
export interface MentionTask {
    id: number
    projectId: number
    userids: number[]
}

/** dialog、task 二选一 */
export interface MentionContext {
    dialog?: Dialog
    task?: MentionTask
    /** 触发字符在行首（斜杠菜单才用） */
    lineStart: boolean
}

interface Member {
    userid: number
    nickname: string
    email?: string
    pinyin?: string
    bot?: number | boolean
    /** 群成员里不能 @ 的 AI 员工为 false */
    mentionable?: boolean
}

interface TaskRow {
    id: number
    name: string
    complete_at?: string | null
}

interface FileRow {
    id: number
    name: string
    ext?: string
    type: string
}

const DELAY = 300
const MEMBER_FRESH = 60_000
const BOT_MANAGER = 'bot-manager@bot.system'

function matches(item: MentionItem, query: string): boolean {
    if (!query) {
        return true
    }
    if (/^\d+$/.test(query) && String(item.id) === query) {
        return true
    }
    return (item.search ?? item.label).toLowerCase().includes(query.toLowerCase())
}

/** 按关键词过滤，过滤后为空的分组去掉 */
export function filterGroups(groups: MentionGroup[], query: string): MentionGroup[] {
    return groups
        .map(group => ({...group, items: group.items.filter(item => matches(item, query))}))
        .filter(group => group.items.length > 0)
}

function memberItem(member: Member): MentionItem {
    return {
        id: member.userid,
        label: member.nickname,
        userid: member.userid,
        bot: !!member.bot,
        search: `${member.nickname} ${member.email ?? ''} ${member.pinyin ?? ''}`,
    }
}

function taskItem(task: TaskRow): MentionItem {
    return {id: task.id, label: task.name, tip: task.complete_at ? $L('已完成') : undefined}
}

type ScopeKey = number | string

/** 缓存键：会话 ID，没有会话时 t_任务ID */
function scopeKey({dialog, task}: Pick<MentionContext, 'dialog' | 'task'>): ScopeKey {
    return dialog ? dialog.id : `t_${task?.id ?? 0}`
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export interface SearchUser extends Member {
    userimg?: string
    online?: boolean | number
}

/** 群主或无群主的群才能 @ 群外成员（没有会话的任务输入框也可以） */
export function canMentionOutsiders(dialog?: Dialog): boolean {
    return !dialog || (dialog.type === 'group' && [0, useUserStore().userId].includes(Number(dialog.owner_id ?? 0)))
}

/** 搜索全部成员（服务端已按昵称、邮箱、拼音搜过） */
export async function searchUsers(query: string): Promise<SearchUser[]> {
    const {data} = await get<SearchUser[]>('users/search', {keys: {key: query, bot: 2, mention: 1}, state: 1, take: 30})
    return data
}

/** 去掉群内成员，最近单聊过的 5 人排前面 */
export function rankOutsiders<T extends {userid: number}>(list: T[], exclude: Set<number>): T[] {
    const recent = useDialogStore().dialogs
        .filter(item => item.type === 'user' && !item.bot && item.last_at)
        .sort((a, b) => (b.last_at ?? '').localeCompare(a.last_at ?? ''))
        .slice(0, 5)
    const lastAt = (userid: number) => recent.find(item => item.dialog_user?.userid === userid)?.last_at ?? ''
    return list
        .filter(item => !exclude.has(item.userid))
        .sort((a, b) => lastAt(b.userid).localeCompare(lastAt(a.userid)))
}

const projectIds = new Map<number, number>()

async function projectIdOf({dialog, task}: Pick<MentionContext, 'dialog' | 'task'>): Promise<number> {
    if (!dialog) {
        return task?.projectId ?? 0
    }
    const id = Number(dialog.group_info?.id) || 0
    if (dialog.group_type === 'project') {
        return id
    }
    if (dialog.group_type !== 'task' || id <= 0) {
        return 0
    }
    if (!projectIds.has(id)) {
        const {data} = await get<{project_id: number}>('project/task/one', {task_id: id})
        projectIds.set(id, Number(data.project_id) || 0)
    }
    return projectIds.get(id)!
}

/** 本项目任务、我负责的未完成任务、我协助的任务 */
export async function loadBaseTasks(context: Pick<MentionContext, 'dialog' | 'task'>): Promise<MentionGroup[]> {
    const page = (data: Record<string, unknown>) => get<{data: TaskRow[]}>('project/task/lists', {pagesize: 100, ...data})
        .then(({data: result}) => result.data, () => [])
    const projectId = await projectIdOf(context).catch(() => 0)
    const mine = {parent_id: -1, scope: 'all_project', keys: {status: 'uncompleted'}, sorts: {end_at: 'asc'}}
    const [project, own, assist] = await Promise.all([
        projectId > 0 ? page({project_id: projectId, parent_id: -1, sorts: {complete_at: 'asc'}}) : Promise.resolve([]),
        page({...mine, owner: 1}),
        page({...mine, owner: 0}),
    ])
    return [
        {title: $L('项目任务'), items: project.map(taskItem)},
        {title: $L('我的待完成任务'), items: own.map(taskItem)},
        {title: $L('我协助的任务'), items: assist.map(taskItem)},
    ].filter(group => group.items.length > 0)
}

/** 全部项目按名称搜任务（补「其他任务」） */
export async function searchTasks(query: string): Promise<MentionItem[]> {
    const {data} = await get<{data: TaskRow[]}>('project/task/lists', {keys: {name: query}, parent_id: -1, scope: 'all_project', pagesize: 50})
    return data.data.map(taskItem)
}

/** 基础任务后面补上搜到的、前面没有的任务 */
export function withOtherTasks(base: MentionGroup[], found: MentionItem[]): MentionGroup[] {
    const exists = new Set(base.flatMap(group => group.items.map(item => item.id)))
    const others = found.filter(task => !exists.has(task.id))
    return others.length > 0 ? [...base, {title: $L('其他任务'), items: others}] : base
}

export async function searchFiles(query: string): Promise<MentionGroup[]> {
    const {data} = await get<FileRow[]>('file/search', {key: query})
    return [{
        title: $L('文件分享查看'),
        items: data.filter(item => item.type !== 'folder').map(item => ({id: item.id, label: item.ext ? `${item.name}.${item.ext}` : item.name})),
    }]
}

export async function searchReports(query: string): Promise<MentionGroup[]> {
    const list = (path: string) => get<{data: {id: number, title: string}[]}>(path, {keys: {key: query}})
        .then(({data}) => data.data.map(item => ({id: item.id, label: item.title})))
    const [mine, received] = await Promise.all([list('report/my'), list('report/receive')])
    return [{title: $L('我的报告'), items: mine}, {title: $L('收到的报告'), items: received}]
}

export function createMentionSource() {
    const members = new Map<ScopeKey, {time: number, items: MentionItem[]}>()
    const outsiders = new Map<string, MentionItem[]>()
    const baseTasks = new Map<ScopeKey, MentionGroup[]>()
    const taskSearches = new Map<string, MentionItem[]>()
    const files = new Map<string, MentionGroup[]>()
    const reports = new Map<string, MentionGroup[]>()
    /** 每次 load 递增，旧请求的结果不再回调 */
    let serial = 0

    async function loadMembers({dialog, task}: MentionContext): Promise<MentionItem[]> {
        const key = scopeKey({dialog, task})
        const cached = members.get(key)
        if (cached && Date.now() - cached.time < MEMBER_FRESH) {
            return cached.items
        }
        const list = dialog
            ? (await get<Member[]>('dialog/user', {dialog_id: dialog.id, getuser: 1})).data
            : (await Promise.all((task?.userids ?? []).map(userid => useUserBasicStore().load(userid))))
                    .filter(user => !!user)
                    .map(user => ({...user, nickname: user.nickname ?? '', pinyin: user['pinyin'] as string | undefined}))
        const items = list.filter((member: Member) => member.mentionable !== false).map(memberItem)
        members.set(key, {time: Date.now(), items})
        return items
    }

    async function loadOutsiders(query: string, exclude: Set<number>): Promise<MentionItem[]> {
        let list = outsiders.get(query)
        if (!list) {
            list = (await searchUsers(query)).map(memberItem)
            outsiders.set(query, list)
        }
        return rankOutsiders(list.map(item => ({...item, userid: item.userid!})), exclude)
    }

    function userGroups(inside: MentionItem[], outside: MentionItem[]): MentionGroup[] {
        const groups: MentionGroup[] = []
        if (inside.length > 2) {
            groups.push({items: [{id: 0, label: $L('所有人.All'), all: true}]})
        }
        if (outside.length > 0) {
            groups.push({title: $L('群内成员'), items: inside}, {title: $L('群外成员'), items: outside})
        } else {
            groups.push({title: inside.length > 2 ? $L('群成员') : undefined, items: inside})
        }
        return groups
    }

    async function cachedBaseTasks(context: MentionContext): Promise<MentionGroup[]> {
        const key = scopeKey(context)
        let groups = baseTasks.get(key)
        if (!groups) {
            groups = await loadBaseTasks(context)
            baseTasks.set(key, groups)
        }
        return groups
    }

    function slashGroups({dialog, lineStart}: MentionContext): MentionGroup[] {
        const base: MentionItem[] = [
            {id: 'mention', label: $L('提及'), tip: '@', open: '@'},
            {id: 'task', label: $L('任务'), tip: '#', open: '#'},
            {id: 'file', label: $L('文件'), tip: '~', open: '~'},
            {id: 'report', label: $L('工作报告'), tip: '%', open: '%'},
        ]
        const isBot = dialog?.type === 'user' && !!dialog.bot
        const manager = isBot && dialog?.email === BOT_MANAGER
        const own = isBot && dialog?.bot === useUserStore().userId
        if (!lineStart || !(manager || own)) {
            return [{items: base}]
        }
        const commands: [string, string][] = [
            ...(manager ? [['list', '我的机器人'], ['newbot', '新建机器人']] as [string, string][] : []),
            ['help', '帮助指令'],
            ['api', 'API接口文档'],
            ['info', '机器人信息'],
            ['setname', '设置名称'],
            ['deletebot', '删除机器人'],
            ['token', '机器人Token'],
            ['revoke', '更新Token'],
            ['clearday', '设置保留消息时间'],
            ['webhook', '设置Webhook'],
            ['dialog', '对话列表'],
        ]
        return [
            {title: $L('快捷菜单'), items: base},
            {
                title: $L('机器人命令'),
                items: commands.map(([id, label]) => ({id, label: $L(label), tip: `/${id}`, command: `/${id}`, search: `${$L(label)} ${id}`})),
            },
        ]
    }

    /**
     * 取列表：emit 可能调用多次（先缓存后新结果），loading 为真表示还在请求
     * 新的 load 开始后，旧的不再回调；结果都按关键词再过滤一遍（接口搜的字段可能更宽）
     */
    async function load(char: SuggestChar, query: string, context: MentionContext, emit: (groups: MentionGroup[], loading: boolean) => void): Promise<void> {
        const id = ++serial
        const live = () => id === serial
        const send = (groups: MentionGroup[], loading: boolean) => live() && emit(filterGroups(groups, query), loading)
        /** 停顿 300ms，期间有新的 load 返回 false */
        const settle = async () => {
            await sleep(DELAY)
            return live()
        }
        const {dialog} = context
        const key = scopeKey(context)
        try {
            switch (char) {
                case '@': {
                    const cached = members.get(key)?.items
                    const withOutside = canMentionOutsiders(dialog)
                    if (cached) {
                        send(userGroups(cached, []), true)
                    }
                    const inside = await loadMembers(context).catch(() => cached ?? [])
                    send(userGroups(inside, []), withOutside)
                    // 第一次打开不等，之后输入关键词停顿再搜
                    if (!withOutside || (!outsiders.has(query) && cached && !(await settle())) || !live()) {
                        return
                    }
                    const outside = await loadOutsiders(query, new Set(inside.map(item => item.userid!))).catch(() => [])
                    send(userGroups(inside, outside), false)
                    return
                }
                case '#': {
                    const cached = baseTasks.get(key)
                    const searched = !query || taskSearches.has(query)
                    if (cached) {
                        send(withOtherTasks(cached, taskSearches.get(query) ?? []), !searched)
                    }
                    const base = await cachedBaseTasks(context)
                    send(withOtherTasks(base, taskSearches.get(query) ?? []), !searched)
                    if (searched || !(await settle())) {
                        return
                    }
                    const found = await searchTasks(query)
                    taskSearches.set(query, found)
                    send(withOtherTasks(base, found), false)
                    return
                }
                case '~':
                case '%': {
                    const cache = char === '~' ? files : reports
                    const cached = cache.get(query)
                    if (cached) {
                        send(cached, false)
                        return
                    }
                    send([], true)
                    if (!(await settle())) {
                        return
                    }
                    const groups = await (char === '~' ? searchFiles(query) : searchReports(query))
                    cache.set(query, groups)
                    send(groups, false)
                    return
                }
                case '/':
                    send(slashGroups(context), false)
            }
        } catch {
            send([], false)
        }
    }

    return {load}
}
