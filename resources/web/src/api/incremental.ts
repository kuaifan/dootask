/**
 * 增量拉取：列表接口带 timerange=上次有更新的时间,上次有删除的时间，只返回这之后更新的数据和删除的 ID
 * - 同一接口、同一组查询条件（不含分页）记一条时间，存 IndexedDB 的 callAt（与旧版同一个键）
 * - 只有第 1 页的结果推进时间；Electron 子窗口、App 子页面只读不写
 *
 * const sync = incremental('projects', query)
 * const {data} = await get('project/lists', sync.query)
 * forget(sync.save(data))
 */
import type {ApiData} from './client'
import {onCacheRead} from '@/app/cache'
import {isSecondaryPage} from '@/platform/page'
import {idbGet, idbSaveLater} from '@/storage/idb'

interface CallAt {
    key: string
    updated: number
    deleted: number
}

declare module '@/storage/idb' {
    interface IdbSchema {
        callAt: CallAt[]
    }
}

export interface IncrementalPage {
    total: number
    current_page: number
    deleted_id?: number[]
}

const records = new Map<string, CallAt>()

onCacheRead(async () => {
    records.clear()
    for (const item of await idbGet('callAt') ?? []) {
        records.set(item.key, item)
    }
})

function persist() {
    if (!isSecondaryPage()) {
        idbSaveLater('callAt', [...records.values()])
    }
}

/** 查询条件（不含分页、时间范围）按键名排序后拼成记录的键 */
export function incrementalKey(name: string, query: ApiData): string {
    const params = Object.keys(query)
        .filter(key => !['page', 'pagesize', 'timerange'].includes(key))
        .sort()
        .map(key => `${key}=${JSON.stringify(query[key])}`)
    return `${name}::${params.join('&')}`
}

export function incremental(name: string, query: ApiData = {}): {query: ApiData, save: (page: IncrementalPage) => number[]} {
    const key = incrementalKey(name, query)
    const record = records.get(key) ?? {key, updated: 0, deleted: 0}
    const startedAt = Math.floor(Date.now() / 1000)
    return {
        query: {...query, timerange: query['timerange'] ?? `${record.updated},${record.deleted}`},
        /** 记下这次的时间，返回已删除的 ID */
        save({total, current_page, deleted_id}) {
            if (current_page !== 1) {
                return []
            }
            const deleted = Array.isArray(deleted_id) ? deleted_id : []
            if (total > 0 || deleted.length > 0) {
                records.set(key, {
                    key,
                    updated: total > 0 ? startedAt : record.updated,
                    deleted: deleted.length > 0 ? startedAt : record.deleted,
                })
                persist()
            }
            return deleted
        },
    }
}

/** 清掉某类接口的全部记录（下次全量拉取），如切换负责人视角后 */
export function resetIncremental(name: string): void {
    for (const key of records.keys()) {
        if (key.startsWith(`${name}::`)) {
            records.delete(key)
        }
    }
    persist()
}
