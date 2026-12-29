/**
 * 应用搜索与匹配规则（纯函数）：应用页内搜索、全局搜索共用
 * - 匹配字段：显示名称（支持空格多词）、中文拼音全拼与首字母（带缓存）、微应用短 ID / 完整 ID / 入口 key、系统卡片英文标识
 * - 排序优先级：名称精确 > 标识/全拼/首字母精确 > 名称前缀 > 全拼/首字母前缀 > 标识词前缀 > 名称包含 > 全拼/首字母包含 > 多词名称 > 标识包含 > 多词混合
 * - 全局搜索纳入范围：全部有菜单位置的微应用 + 可从任意页面直达的系统功能卡片
 */
import {pinyin} from 'pinyin-pro'
import type {AppCard, SystemCard, SystemCardValue} from './cards'
import {microCardKey} from './cards'
import type {MicroAppMenu} from '@/microapp/menus'

/** 社区应用 ID 前缀：community_<author>_<slug> */
const COMMUNITY_PREFIX = /^community_[^_]+_/
const HAS_CJK = /[\u3400-\u9fff]/

interface PinyinTokens {
    /** 去空格全拼（含混合英文），如「效能 BI」→ xiaonengbi */
    full: string
    /** 首字母（含混合英文），如「效能 BI」→ xnbi，「工资条」→ gzt */
    initials: string
    /** 纯中文首字母（仅中英混排且与 initials 不同时保留），如「效能 BI」→ xn */
    zhInitials: string
}

const pinyinCache = new Map<string, PinyinTokens>()

function labelPinyin(rawLabel: string): PinyinTokens {
    const key = rawLabel.trim()
    const cached = pinyinCache.get(key)
    if (cached) {
        return cached
    }
    if (!key || !HAS_CJK.test(key)) {
        const empty: PinyinTokens = {full: '', initials: '', zhInitials: ''}
        pinyinCache.set(key, empty)
        return empty
    }
    const compact = key.replace(/\s+/g, '')
    const full = pinyin(compact, {toneType: 'none', separator: '', nonZh: 'consecutive', v: true}).toLowerCase()
    const initials = pinyin(compact, {toneType: 'none', pattern: 'first', separator: '', nonZh: 'consecutive', v: true}).toLowerCase()
    const zhOnly = pinyin(compact, {toneType: 'none', pattern: 'first', separator: '', nonZh: 'removed', v: true}).toLowerCase()
    const tokens: PinyinTokens = {full, initials, zhInitials: zhOnly !== initials ? zhOnly : ''}
    pinyinCache.set(key, tokens)
    return tokens
}

/** 可在全局搜索任意页面直接触发的系统功能（不依赖应用页局部弹窗 / 抽屉） */
export const GLOBAL_SEARCH_SYSTEM_VALUES: ReadonlySet<SystemCardValue> = new Set([
    'calendar',
    'file',
    'favorite',
    'recent',
    'report',
    'mybot',
    'signin',
    'meeting',
    'createGroup',
    'addProject',
    'addTask',
    'setting',
    'complaint',
    'allUser',
])

/** 去掉 community_<author>_ 前缀，保留便于搜索的短 ID */
export function shortAppId(id: string): string {
    return id.trim().replace(COMMUNITY_PREFIX, '')
}

function uniqueLower(values: readonly (string | undefined)[]): string[] {
    const seen = new Set<string>()
    const list: string[] = []
    for (const raw of values) {
        const value = raw?.trim().toLowerCase()
        if (value && !seen.has(value)) {
            seen.add(value)
            list.push(value)
        }
    }
    return list
}

/** 拆出别名里的分词片段（例如 bi-insights → bi、insights；addProject → add、project） */
function aliasSegments(alias: string): string[] {
    return alias
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[\s_\-:/]+/)
        .filter(Boolean)
}

interface CardSearchFields {
    label: string
    pinyinKeys: string[]
    aliases: string[]
}

function cardSearchFields(card: AppCard): CardSearchFields {
    const rawLabel = card.kind === 'micro' ? card.menu.label : card.system.label
    const py = labelPinyin(rawLabel)
    const pinyinKeys = uniqueLower([py.full, py.initials, py.zhInitials])

    if (card.kind === 'micro') {
        const shortId = shortAppId(card.menu.id)
        const rawAliases = [shortId, card.menu.id, card.menu.key]
        const segments = rawAliases.flatMap(aliasSegments)
        return {
            label: rawLabel.trim().toLowerCase(),
            pinyinKeys,
            aliases: uniqueLower([...rawAliases, ...segments]),
        }
    }
    const rawAliases = [card.system.value, card.system.icon]
    const segments = rawAliases.flatMap(aliasSegments)
    return {
        label: rawLabel.trim().toLowerCase(),
        pinyinKeys,
        aliases: uniqueLower([...rawAliases, ...segments]),
    }
}

/** 计算单张应用卡片对关键词的匹配分（0 表示不命中，越大越靠前） */
export function scoreAppCard(card: AppCard, keyword: string): number {
    const query = keyword.trim().toLowerCase()
    if (!query) {
        return 1
    }
    const {label, pinyinKeys, aliases} = cardSearchFields(card)
    if (label === query) {
        return 100
    }
    if (aliases.some(alias => alias === query) || pinyinKeys.some(py => py === query)) {
        return 90
    }
    if (label.startsWith(query)) {
        return 80
    }
    if (pinyinKeys.some(py => py.startsWith(query))) {
        return 75
    }
    if (aliases.some(alias => alias.startsWith(query))) {
        return 70
    }
    if (label.includes(query)) {
        return 60
    }
    if (pinyinKeys.some(py => py.includes(query))) {
        return 55
    }
    if (aliases.some(alias => alias.includes(query))) {
        return 40
    }

    const terms = query.split(/\s+/).filter(Boolean)
    if (terms.length <= 1) {
        return 0
    }
    if (terms.every(term => label.includes(term))) {
        return 50
    }
    const allMatched = terms.every(term =>
        label.includes(term)
        || pinyinKeys.some(py => py.includes(term))
        || aliases.some(alias => alias.includes(term)),
    )
    return allMatched ? 30 : 0
}

/** 按关键词过滤并按相关度排序；无关键词时保持原顺序（保留用户自定义排序） */
export function filterAppCards(cards: readonly AppCard[], keyword: string): AppCard[] {
    if (!keyword.trim()) {
        return [...cards]
    }
    return cards
        .map((card, index) => ({card, index, score: scoreAppCard(card, keyword)}))
        .filter(entry => entry.score > 0)
        .sort((a, b) => b.score - a.score || a.index - b.index)
        .map(entry => entry.card)
}

/** 收集全局搜索可用的应用卡片：全部可见微应用菜单 + 可全局直达的系统功能卡片 */
export function collectGlobalAppCards(menus: readonly MicroAppMenu[], systems: readonly SystemCard[]): AppCard[] {
    const seen = new Set<string>()
    const microCards: AppCard[] = []
    for (const menu of menus) {
        if (!menu.location || seen.has(menu.name)) {
            continue
        }
        seen.add(menu.name)
        microCards.push({key: microCardKey(menu), kind: 'micro', menu})
    }
    const systemList: AppCard[] = systems
        .filter(system => GLOBAL_SEARCH_SYSTEM_VALUES.has(system.value))
        .sort((a, b) => a.sort - b.sort)
        .map(system => ({key: `system:${system.value}`, kind: 'system', system}))
    return [...microCards, ...systemList]
}
