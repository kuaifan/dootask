/**
 * AI 搜索的本地记录：按用户存在 IDB aiSearch 下（清缓存时保留）
 * - used：用过 AI 搜索后，搜索框空状态的功能说明收成一行
 * - history：最近的 AI 搜索（会话 ID + 搜索内容），最新在前，最多 5 条
 */
import {$L} from '@/i18n'
import {dayjs} from '@/utils/dayjs'

export interface AiSearchHistoryItem {
    /** 会话 ID */
    id: number
    keyword: string
    /** 秒级时间戳 */
    time: number
}

export interface AiSearchRecord {
    used: boolean
    history: AiSearchHistoryItem[]
}

declare module '@/storage/idb' {
    interface IdbSchema {
        aiSearch: Record<string, AiSearchRecord>
    }
}

export const HISTORY_LIMIT = 5

/** 读出的记录过滤掉残缺项 */
export function normalizeRecord(record: Partial<AiSearchRecord> | undefined): AiSearchRecord {
    const history = Array.isArray(record?.history) ? record.history : []
    return {
        used: !!record?.used,
        history: history.filter(item => item && item.id > 0 && typeof item.keyword === 'string' && item.keyword).slice(0, HISTORY_LIMIT),
    }
}

/** 记一条搜索：放到最前，同会话、同内容的旧记录去掉 */
export function pushHistory(history: readonly AiSearchHistoryItem[], item: AiSearchHistoryItem): AiSearchHistoryItem[] {
    return [item, ...history.filter(old => old.id !== item.id && old.keyword !== item.keyword)].slice(0, HISTORY_LIMIT)
}

/** 记录时间：刚刚 / n 分钟前 / n 小时前 / n 天前（7 天内）/ MM-DD */
export function historyTimeText(time: number, now = dayjs().unix()): string {
    if (!time) {
        return ''
    }
    const seconds = now - time
    if (seconds < 60) {
        return $L('刚刚')
    }
    if (seconds < 3600) {
        return $L('(*)分钟前', Math.floor(seconds / 60))
    }
    if (seconds < 86400) {
        return $L('(*)小时前', Math.floor(seconds / 3600))
    }
    if (seconds < 86400 * 7) {
        return $L('(*)天前', Math.floor(seconds / 86400))
    }
    return dayjs.unix(time).format('MM-DD')
}
