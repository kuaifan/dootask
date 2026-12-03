/**
 * 全局搜索的五类来源：请求 search/{类型}，转成统一的结果项
 */
import {get} from '@/api/client'
import {messageDesc, type MessageData} from '@/dialog/message-desc'
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import {useUserStore} from '@/user/store'
import {dayjs} from '@/utils/dayjs'
import {decodeEntities} from '@/utils/html'
import {formatSize} from '@/utils/size'

export type SearchType = 'task' | 'project' | 'message' | 'contact' | 'file'

export const SEARCH_TYPES: {type: SearchType, name: string}[] = [
    {type: 'task', name: '任务'},
    {type: 'project', name: '项目'},
    {type: 'message', name: '消息'},
    {type: 'contact', name: '联系人'},
    {type: 'file', name: '文件'},
]

type TaskIcon = {kind: 'task' | 'project'}
type UserIcon = {kind: 'user', userid: number}
type DialogIcon = {kind: 'dialog', avatar?: string, groupType?: string, person?: boolean}
type FileIcon = {kind: 'file', fileType: string, share: boolean}

export type SearchIcon = TaskIcon | UserIcon | DialogIcon | FileIcon

export interface SearchTag {
    name: string
    tone: 'success' | 'danger' | 'warning' | 'muted' | 'info'
}

interface BaseItem {
    /** 搜索时的关键词，换关键词后旧结果不显示 */
    key: string
    /** 去重用：同类型里相同的视为同一条 */
    uid: string
    id: number
    title: string
    desc: string
    activity: string
    icon: SearchIcon
    tags: SearchTag[]
}

export interface TaskRaw {id: number, name: string, desc?: string, end_at?: string, complete_at?: string, overdue?: boolean, archived_at?: string}
export interface ProjectRaw {id: number, name: string, desc?: string, updated_at?: string, owner?: number, archived_at?: string}
export interface MessageRaw {
    id: number
    name: string
    type: string
    group_type?: string
    avatar?: string
    dialog_user?: {userid: number}
    bot?: number
    email?: string
    last_msg?: MessageData
    last_at?: string
    search_msg_id?: number | string
}
export interface ContactRaw {userid: number, nickname: string, profession?: string, line_at?: string, search_tags?: string[]}
export interface FileRaw {id: number, pid: number, name: string, type: string, size: number, share?: number, userid: number, updated_at?: string}

type Item<T extends SearchType, R> = BaseItem & {type: T, raw: R}

export type SearchItem = Item<'task', TaskRaw> | Item<'project', ProjectRaw> | Item<'message', MessageRaw> | Item<'contact', ContactRaw> | Item<'file', FileRaw>

const DAY_SECONDS = 86400

/** 结果右上角的时间：今天 HH:mm、今年 MM/DD、更早 YYYY/MM/DD */
export function formatActivity(date: string, now = serverNow()): string {
    const time = dayjs(date)
    if (!time.isValid()) {
        return ''
    }
    if (time.isSame(now, 'day')) {
        return time.format('HH:mm')
    }
    return time.format(time.isSame(now, 'year') ? 'MM/DD' : 'YYYY/MM/DD')
}

function taskTags(item: TaskRaw): SearchTag[] {
    const tags: SearchTag[] = []
    if (item.complete_at) {
        tags.push({name: $L('已完成'), tone: 'success'})
    } else if (item.overdue) {
        tags.push({name: $L('超期'), tone: 'danger'})
    } else if (item.end_at && dayjs(item.end_at).unix() - serverNow().unix() < DAY_SECONDS) {
        tags.push({name: $L('即将到期'), tone: 'warning'})
    }
    if (item.archived_at) {
        tags.push({name: $L('已归档'), tone: 'muted'})
    }
    return tags
}

function messageIcon(item: MessageRaw): SearchIcon {
    if (item.type === 'group') {
        return item.avatar ? {kind: 'dialog', avatar: item.avatar} : {kind: 'dialog', groupType: item.group_type}
    }
    return item.dialog_user ? {kind: 'user', userid: item.dialog_user.userid} : {kind: 'dialog', person: true}
}

const params = (key: string, take: number, extra?: Record<string, string>) => ({key, search_type: 'text', take, ...extra})

async function searchTask(key: string, take: number): Promise<SearchItem[]> {
    const {data} = await get<TaskRaw[]>('search/task', params(key, take))
    return data.map(raw => ({
        key, type: 'task', raw, uid: String(raw.id), id: raw.id,
        title: raw.name, desc: decodeEntities(raw.desc ?? ''), activity: raw.end_at ?? '',
        icon: {kind: 'task'}, tags: taskTags(raw),
    }))
}

async function searchProject(key: string, take: number): Promise<SearchItem[]> {
    const {data} = await get<ProjectRaw[]>('search/project', params(key, take))
    return data.map(raw => {
        const tags: SearchTag[] = []
        if (raw.owner) {
            tags.push({name: $L('负责人'), tone: 'success'})
        }
        if (raw.archived_at) {
            tags.push({name: $L('已归档'), tone: 'muted'})
        }
        return {
            key, type: 'project', raw, uid: String(raw.id), id: raw.id,
            title: raw.name, desc: decodeEntities(raw.desc ?? ''), activity: raw.updated_at ?? '',
            icon: {kind: 'project'}, tags,
        }
    })
}

async function searchMessage(key: string, take: number): Promise<SearchItem[]> {
    const {data} = await get<{data: MessageRaw[]}>('search/message', params(key, take, {mode: 'dialog'}))
    return data.data.map(raw => ({
        key, type: 'message', raw, uid: `${raw.id}-${raw.search_msg_id ?? ''}`, id: raw.id,
        title: raw.name, desc: messageDesc(raw.last_msg), activity: raw.last_at ?? '',
        icon: messageIcon(raw), tags: [],
    }))
}

async function searchContact(key: string, take: number): Promise<SearchItem[]> {
    const {data} = await get<ContactRaw[]>('search/contact', params(key, take))
    const keyLower = key.toLowerCase()
    return data.map(raw => ({
        key, type: 'contact', raw, uid: String(raw.userid), id: raw.userid,
        title: raw.nickname, desc: raw.profession ?? '', activity: raw.line_at ?? '',
        icon: {kind: 'user', userid: raw.userid},
        // 只显示匹配关键词的个人标签
        tags: (raw.search_tags ?? []).filter(name => name.toLowerCase().includes(keyLower)).map(name => ({name, tone: 'info'})),
    }))
}

async function searchFile(key: string, take: number): Promise<SearchItem[]> {
    const {data} = await get<FileRaw[]>('search/file', params(key, take))
    const userId = useUserStore().userId
    return data.map(raw => ({
        key, type: 'file', raw, uid: String(raw.id), id: raw.id,
        title: raw.name, desc: raw.type === 'folder' ? '' : formatSize(raw.size), activity: raw.updated_at ?? '',
        icon: {kind: 'file', fileType: raw.type, share: !!raw.share},
        tags: raw.share ? [{name: raw.userid === userId ? $L('已共享') : $L('共享'), tone: 'success'}] : [],
    }))
}

export const searchSources: Record<SearchType, (key: string, take: number) => Promise<SearchItem[]>> = {
    task: searchTask,
    project: searchProject,
    message: searchMessage,
    contact: searchContact,
    file: searchFile,
}
