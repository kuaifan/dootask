/**
 * 全局搜索的数据源与 Provider 注册表
 * - 内置 6 类核心源：应用（本地 0ms 瞬时匹配）+ 任务 / 项目 / 消息 / 联系人 / 文件（search/{类型}）
 * - 预留 Provider 注册表（registerSearchProvider）与 plugin:<appid> 类型：
 *   未来插件按 Nextcloud Unified Search 模式声明服务端 HTTP 搜索端点后，可动态注册为 async Provider，
 *   无需改动 useSearch / SearchPanel 核心状态机与点击跳转逻辑
 */
import {getActivePinia} from 'pinia'
import {computed, shallowRef} from 'vue'
import {get} from '@/api/client'
import {systemCards, type SystemCardValue} from '@/application/cards'
import {systemCardIcon} from '@/application/open'
import {collectGlobalAppCards, filterAppCards} from '@/application/search'
import {messageDesc, type MessageData} from '@/dialog/message-desc'
import {$L} from '@/i18n'
import {useAppBadgeStore} from '@/microapp/badges'
import type {MicroAppOpenRequest, MicroAppQuery} from '@/microapp/config'
import {useMicroAppStore} from '@/microapp/store'
import {useBadgeStore} from '@/shell/badges'
import {useFunctionsStore} from '@/system/functions'
import {serverNow} from '@/system/server-time'
import {useUserStore} from '@/user/store'
import {dayjs} from '@/utils/dayjs'
import {decodeEntities} from '@/utils/html'
import {formatSize} from '@/utils/size'

export type CoreSearchType = 'app' | 'task' | 'project' | 'message' | 'contact' | 'file'
export type PluginSearchType = `plugin:${string}`
export type SearchType = CoreSearchType | PluginSearchType

type AppIcon = {kind: 'app', icon: string, badgeCount?: number, badgeDot?: boolean}
type TaskIcon = {kind: 'task' | 'project'}
type UserIcon = {kind: 'user', userid: number}
type DialogIcon = {kind: 'dialog', avatar?: string, groupType?: string, person?: boolean}
type FileIcon = {kind: 'file', fileType: string, share: boolean}

export type SearchIcon = AppIcon | TaskIcon | UserIcon | DialogIcon | FileIcon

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

export interface AppRaw {
    kind: 'micro' | 'system'
    /** 微应用打开请求（未来应用内内容搜索可带 query 直达具体记录） */
    micro?: MicroAppOpenRequest
    /** 系统功能卡片标识 */
    system?: SystemCardValue
}

/** 预留：未来服务端 HTTP 联邦搜索返回的插件内容项 */
export interface PluginContentRaw {
    appId: string
    key?: string
    query?: MicroAppQuery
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

export type SearchItem
    = | Item<'app', AppRaw>
        | Item<'task', TaskRaw>
        | Item<'project', ProjectRaw>
        | Item<'message', MessageRaw>
        | Item<'contact', ContactRaw>
        | Item<'file', FileRaw>
        | Item<PluginSearchType, PluginContentRaw>

export type SearchProviderMode = 'instant' | 'async'

export interface SearchProvider {
    type: SearchType
    name: string
    /** 名称是否已按当前语言翻译（内置源为 false，渲染时走 $L；动态插件源为 true） */
    translated?: boolean
    /** instant：纯前端本地源，0ms 立即返回；async：远程接口源，随防抖并发查询 */
    mode: SearchProviderMode
    /** 「全部」视图下的展示上限（缺省使用面板默认 groupLimit） */
    allLimit?: number
    /** 后端是否可能存在超出单次请求上限的更多结果（本地全量源为 false） */
    paginated?: boolean
    /** 插件搜索源所属应用 ID（用于当前应用自动带入、按需胶囊与应用行「搜应用内」） */
    appId?: string
    /** 插件搜索源图标地址（用于按需胶囊与单应用定向搜索） */
    icon?: string
    /** 按需触发：默认不随全局搜索自动扇出，仅在当前应用、单应用钻入或用户点击按需胶囊时查询 */
    onDemand?: boolean
    search: (key: string, take: number, signal?: AbortSignal) => SearchItem[] | Promise<SearchItem[]>
}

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

function searchApp(key: string, take: number): SearchItem[] {
    if (!getActivePinia()) {
        return []
    }
    const microApps = useMicroAppStore()
    const functions = useFunctionsStore()
    const user = useUserStore()
    const appBadges = useAppBadgeStore()
    const badges = useBadgeStore()

    const menus = [...microApps.applicationMenus, ...microApps.mainMenus, ...microApps.adminMenus]
    // 全局搜索允许桌面端直接搜到日历、文件、设置等系统入口
    const systems = systemCards({
        enabled: name => functions.enabled(name),
        isAdmin: user.isAdmin,
        portrait: true,
        app: false,
    })

    const matched = filterAppCards(collectGlobalAppCards(menus, systems), key).slice(0, take)
    return matched.map(card => {
        if (card.kind === 'micro') {
            const admin = card.menu.location === 'application/admin'
            const badge = appBadges.badge(card.menu.id, card.menu.key)
            return {
                key,
                type: 'app',
                uid: card.key,
                id: 0,
                title: card.menu.label,
                desc: $L('应用'),
                activity: '',
                icon: {kind: 'app', icon: card.menu.icon, badgeCount: badge.count, badgeDot: badge.dot},
                tags: admin ? [{name: $L('管理员'), tone: 'muted'}] : [],
                raw: {kind: 'micro', micro: {id: card.menu.id, key: card.menu.key}},
            }
        }
        const admin = !!card.system.admin
        return {
            key,
            type: 'app',
            uid: card.key,
            id: 0,
            title: card.system.label,
            desc: $L('系统功能'),
            activity: '',
            icon: {
                kind: 'app',
                icon: systemCardIcon(card.system.icon),
                badgeCount: card.system.value === 'report' ? badges.report : 0,
            },
            tags: admin ? [{name: $L('管理员'), tone: 'muted'}] : [],
            raw: {kind: 'system', system: card.system.value},
        }
    })
}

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

export const searchSources: Record<CoreSearchType, (key: string, take: number) => SearchItem[] | Promise<SearchItem[]>> = {
    app: searchApp,
    task: searchTask,
    project: searchProject,
    message: searchMessage,
    contact: searchContact,
    file: searchFile,
}

export const coreSearchProviders: readonly SearchProvider[] = [
    {
        type: 'app',
        name: '应用',
        mode: 'instant',
        allLimit: 5,
        paginated: false,
        search: (key, take) => searchSources.app(key, take),
    },
    {
        type: 'task',
        name: '任务',
        mode: 'async',
        paginated: true,
        search: (key, take) => searchSources.task(key, take),
    },
    {
        type: 'project',
        name: '项目',
        mode: 'async',
        paginated: true,
        search: (key, take) => searchSources.project(key, take),
    },
    {
        type: 'message',
        name: '消息',
        mode: 'async',
        paginated: true,
        search: (key, take) => searchSources.message(key, take),
    },
    {
        type: 'contact',
        name: '联系人',
        mode: 'async',
        paginated: true,
        search: (key, take) => searchSources.contact(key, take),
    },
    {
        type: 'file',
        name: '文件',
        mode: 'async',
        paginated: true,
        search: (key, take) => searchSources.file(key, take),
    },
]

const dynamicProviders = shallowRef<SearchProvider[]>([])

/** 注册动态搜索源（如未来按协议接入的插件内容搜索），返回撤销函数 */
export function registerSearchProvider(provider: SearchProvider): () => void {
    dynamicProviders.value = [
        ...dynamicProviders.value.filter(item => item.type !== provider.type),
        provider,
    ]
    return () => {
        dynamicProviders.value = dynamicProviders.value.filter(item => item !== provider)
    }
}

/** 当前生效的全部搜索源：核心源 + 动态注册的插件内容源 */
export const searchProviders = computed<readonly SearchProvider[]>(() => [
    ...coreSearchProviders,
    ...dynamicProviders.value,
])
