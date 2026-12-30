/**
 * 应用中心的卡片、分类与排序规则（纯函数）
 * - 卡片分「常用」「管理员」两组，每组是微应用菜单卡片 + 系统卡片；另支持个人「收藏」置顶到「常用」上方
 * - 排序 key：微应用 `micro:<菜单 name>`，系统卡片 `system:<value>`
 * - 业务分类对齐应用商店固定分类（category.go）：系统卡片归「系统功能」，微应用取 categories，未标注或自定义菜单归「其他」
 * - 已保存的顺序优先；不在已保存顺序里的卡片（如新装的应用）按默认顺序排在后面
 */
import {$L} from '@/i18n'
import type {MicroAppMenu} from '@/microapp/menus'
import type {SystemFunction} from '@/system/functions'

export type CardGroup = 'base' | 'admin'

export const CARD_GROUPS: readonly CardGroup[] = ['base', 'admin']

/** 常用区卡片数超过该阈值时才展示分类筛选，少量应用时保持零干扰 */
export const CATEGORY_BAR_THRESHOLD = 12

export type AppCategoryKey
    = | 'system' | 'collaboration' | 'project' | 'hr' | 'finance' | 'admin'
        | 'customer' | 'document' | 'ai' | 'ops' | 'data' | 'other'

export interface AppCategoryFilter {
    key: AppCategoryKey
    label: string
    count: number
}

const CATEGORY_ORDER: readonly AppCategoryKey[] = [
    'system', 'collaboration', 'project', 'hr', 'finance', 'admin',
    'customer', 'document', 'ai', 'ops', 'data', 'other',
]

const LEGACY_CATEGORY_MAP: Readonly<Record<string, AppCategoryKey>> = {
    productivity: 'collaboration',
    design: 'collaboration',
    development: 'project',
    integration: 'ops',
    automation: 'ops',
    security: 'ops',
    governance: 'ops',
    operations: 'admin',
    administration: 'admin',
    manufacturing: 'admin',
    logistics: 'admin',
    sales: 'customer',
    service: 'customer',
    marketing: 'customer',
    knowledge: 'document',
    compliance: 'finance',
    business: 'finance',
    education: 'hr',
}

const VALID_CATEGORIES = new Set<string>(CATEGORY_ORDER)

export function categoryLabel(key: AppCategoryKey): string {
    switch (key) {
        case 'system': return $L('系统功能')
        case 'collaboration': return $L('协作办公')
        case 'project': return $L('项目研发')
        case 'hr': return $L('人事培训')
        case 'finance': return $L('财务商法')
        case 'admin': return $L('行政资产')
        case 'customer': return $L('客户服务')
        case 'document': return $L('知识文档')
        case 'ai': return $L('AI 智能')
        case 'ops': return $L('运维安全')
        case 'data': return $L('数据报表')
        case 'other': return $L('其他')
    }
}

export function normalizeCategorySlug(raw: string): AppCategoryKey | null {
    const clean = raw.trim().toLowerCase()
    if (!clean) {
        return null
    }
    const mapped = LEGACY_CATEGORY_MAP[clean] ?? clean
    return VALID_CATEGORIES.has(mapped) ? mapped as AppCategoryKey : null
}

/** 卡片归属的业务分类（系统卡片固定为 system，微应用取规整后的 categories，缺失时兜底为 other） */
export function cardCategories(card: AppCard): AppCategoryKey[] {
    if (card.kind === 'system') {
        return ['system']
    }
    const list: AppCategoryKey[] = []
    for (const raw of card.menu.categories ?? []) {
        const slug = normalizeCategorySlug(raw)
        if (slug && slug !== 'system' && !list.includes(slug)) {
            list.push(slug)
        }
    }
    return list.length > 0 ? list : ['other']
}

/** 统计当前列表实际命中的分类（按固定顺序，仅返回有卡片的分类） */
export function buildCategoryFilters(cards: readonly AppCard[]): AppCategoryFilter[] {
    const counts = new Map<AppCategoryKey, number>()
    for (const card of cards) {
        for (const cat of cardCategories(card)) {
            counts.set(cat, (counts.get(cat) ?? 0) + 1)
        }
    }
    return CATEGORY_ORDER
        .filter(key => (counts.get(key) ?? 0) > 0)
        .map(key => ({key, label: categoryLabel(key), count: counts.get(key)!}))
}

export function filterCardsByCategory(cards: readonly AppCard[], category: AppCategoryKey | 'all'): AppCard[] {
    if (category === 'all') {
        return [...cards]
    }
    return cards.filter(card => cardCategories(card).includes(category))
}

export function toggleFavoriteKey(favorites: readonly string[], key: string): {next: string[], favorited: boolean} {
    if (favorites.includes(key)) {
        return {next: favorites.filter(item => item !== key), favorited: false}
    }
    return {next: [key, ...favorites], favorited: true}
}

/** 按收藏顺序挑出当前仍存在的常用卡片 */
export function collectFavoriteCards(baseCards: readonly AppCard[], favorites: readonly string[]): AppCard[] {
    if (favorites.length === 0) {
        return []
    }
    const byKey = new Map(baseCards.map(card => [card.key, card]))
    return favorites.flatMap(key => byKey.get(key) ?? [])
}

export type SystemCardValue
    = | 'calendar' | 'file' | 'favorite' | 'recent' | 'report' | 'mybot' | 'signin' | 'meeting'
        | 'createGroup' | 'word-chain' | 'vote' | 'addProject' | 'addTask' | 'scan' | 'setting'
        | 'ldap' | 'mail' | 'appPush' | 'complaint' | 'exportManage' | 'allUser'

export interface SystemCard {
    value: SystemCardValue
    /** 已翻译的名称 */
    label: string
    /** images/application/ 下的图标文件名（不含扩展名） */
    icon: string
    sort: number
    admin?: boolean
}

export type AppCard
    = | {key: string, kind: 'micro', menu: MicroAppMenu}
        | {key: string, kind: 'system', system: SystemCard}

export interface CardSorts {
    favorites: string[]
    base: string[]
    admin: string[]
}

export function microCardKey(menu: MicroAppMenu): string {
    return `micro:${menu.name || menu.id || menu.url || menu.label || 'unknown'}`
}

/** 一组的默认卡片：微应用在前，系统卡片按默认排序值 */
export function collectCards(menus: readonly MicroAppMenu[], systems: readonly SystemCard[], group: CardGroup): AppCard[] {
    return [
        ...menus.map(menu => ({key: microCardKey(menu), kind: 'micro' as const, menu})),
        ...systems
            .filter(system => !!system.admin === (group === 'admin'))
            .sort((a, b) => a.sort - b.sort)
            .map(system => ({key: `system:${system.value}`, kind: 'system' as const, system})),
    ]
}

/** 按已保存的顺序排，没保存的按原顺序接在后面 */
export function applySavedOrder(cards: readonly AppCard[], saved: readonly string[]): AppCard[] {
    if (saved.length === 0) {
        return [...cards]
    }
    const rank = new Map(saved.map((key, index) => [key, index]))
    const known = cards.filter(card => rank.has(card.key)).sort((a, b) => rank.get(a.key)! - rank.get(b.key)!)
    return [...known, ...cards.filter(card => !rank.has(card.key))]
}

/** 排序过程中卡片来源变了（装 / 卸应用）：保留当前顺序，去掉没了的，新的接在后面；卡片内容取最新的 */
export function mergeCards(current: readonly AppCard[], source: readonly AppCard[]): AppCard[] {
    const map = new Map(source.map(card => [card.key, card]))
    const kept = current.flatMap(card => map.get(card.key) ?? [])
    const keys = new Set(kept.map(card => card.key))
    return [...kept, ...source.filter(card => !keys.has(card.key))]
}

/** 接口返回的排序：只留非空字符串 */
export function normalizeSorts(raw: unknown): CardSorts {
    const source = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
    const pick = (value: unknown) => Array.isArray(value)
        ? [...new Set(value.filter((item): item is string => typeof item === 'string').map(item => item.trim()).filter(Boolean))]
        : []
    return {favorites: pick(source['favorites']), base: pick(source['base']), admin: pick(source['admin'])}
}

/** 提交的排序：常用/管理员和默认顺序一致时提交空数组；收藏直接保留有序清单 */
export function sortPayload(
    lists: Record<CardGroup, readonly AppCard[]>,
    defaults: Record<CardGroup, readonly AppCard[]>,
    favorites: readonly string[] = [],
): CardSorts {
    const keys = (cards: readonly AppCard[]) => cards.map(card => card.key)
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((key, index) => key === b[index])
    return {
        favorites: [...favorites],
        base: same(keys(lists.base), keys(defaults.base)) ? [] : keys(lists.base),
        admin: same(keys(lists.admin), keys(defaults.admin)) ? [] : keys(lists.admin),
    }
}

/** 当前顺序或收藏列表和进入排序时是否不同 */
export function sortChanged(
    lists: Record<CardGroup, readonly AppCard[]>,
    initial: CardSorts,
    favorites: readonly string[] = initial.favorites,
): boolean {
    const favChanged = favorites.length !== initial.favorites.length || favorites.some((key, index) => key !== initial.favorites[index])
    return favChanged || CARD_GROUPS.some(group => {
        const keys = lists[group].map(card => card.key)
        return keys.length !== initial[group].length || keys.some((key, index) => key !== initial[group][index])
    })
}

export interface SystemCardContext {
    enabled: (name: SystemFunction) => boolean
    isAdmin: boolean
    /** 竖屏：多出日历、文件、设置 */
    portrait: boolean
    /** App：多出扫一扫 */
    app: boolean
}

/** 当前可见的系统卡片（显示条件见 features.md 6.1） */
export function systemCards({enabled, isAdmin, portrait, app}: SystemCardContext): SystemCard[] {
    const cards: (SystemCard | false)[] = [
        portrait && enabled('calendar') && {value: 'calendar', label: $L('日历'), icon: 'calendar', sort: 10},
        portrait && {value: 'file', label: $L('文件'), icon: 'file', sort: 20},
        enabled('favorite') && {value: 'favorite', label: $L('我的收藏'), icon: 'favorite', sort: 45},
        enabled('recent') && {value: 'recent', label: $L('最近打开'), icon: 'recent', sort: 47},
        enabled('report') && {value: 'report', label: $L('工作报告'), icon: 'report', sort: 50},
        {value: 'mybot', label: $L('我的机器人'), icon: 'mybot', sort: 55},
        enabled('checkin') && {value: 'signin', label: $L('签到打卡'), icon: 'signin', sort: 70},
        {value: 'meeting', label: $L('在线会议'), icon: 'meeting', sort: 80},
        {value: 'createGroup', label: $L('创建群组'), icon: 'create-group', sort: 85},
        {value: 'word-chain', label: $L('群接龙'), icon: 'word-chain', sort: 90},
        {value: 'vote', label: $L('群投票'), icon: 'vote', sort: 100},
        {value: 'addProject', label: $L('创建项目'), icon: 'add-project', sort: 110},
        {value: 'addTask', label: $L('添加任务'), icon: 'add-task', sort: 120},
        app && {value: 'scan', label: $L('扫一扫'), icon: 'scan', sort: 130},
        portrait && {value: 'setting', label: $L('设置'), icon: 'setting', sort: 140},
        {value: 'ldap', label: 'LDAP', icon: 'ldap', sort: 160, admin: true},
        {value: 'mail', label: $L('邮件通知'), icon: 'mail', sort: 170, admin: true},
        {value: 'appPush', label: $L('APP 推送'), icon: 'app-push', sort: 180, admin: true},
        {value: 'complaint', label: $L('举报管理'), icon: 'complaint', sort: 190, admin: true},
        {value: 'exportManage', label: $L('数据导出'), icon: 'export', sort: 195, admin: true},
        {value: 'allUser', label: $L('团队管理'), icon: 'all-user', sort: 200, admin: true},
    ]
    return cards
        .filter((card): card is SystemCard => !!card && (!card.admin || isAdmin))
}
