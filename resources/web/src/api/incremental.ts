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
import {idbGet, idbSaveLater, idbWhenSaved, type IdbKey} from '@/storage/idb'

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
/** 仅包含对应业务缓存已真正落盘的游标，避免 A 缓存落盘时把尚在防抖期的 B 游标一并写进 IDB */
const persisted = new Map<string, CallAt>()
/** 缓存重载或清游标时递增，避免旧的等待任务把过期游标写回 */
let epoch = 0

onCacheRead(async () => {
    epoch++
    records.clear()
    persisted.clear()
    for (const item of await idbGet('callAt') ?? []) {
        records.set(item.key, item)
        persisted.set(item.key, item)
    }
}, 'core')

function persistRecord(record: CallAt, afterKey?: IdbKey) {
    if (isSecondaryPage()) {
        return
    }
    if (!afterKey) {
        persisted.set(record.key, record)
        idbSaveLater('callAt', [...persisted.values()])
        return
    }
    // 等到当前调用栈（例如紧随其后的 forget()）排好缓存写入，再等对应业务缓存真正落盘后才写该条游标，
    // 防止页面在缓存防抖期内刷新导致「游标已写、缓存为空」的永久空列表。
    const currentEpoch = epoch
    void Promise.resolve().then(() => idbWhenSaved(afterKey)).then(() => {
        if (currentEpoch === epoch && records.get(record.key) === record && !isSecondaryPage()) {
            persisted.set(record.key, record)
            idbSaveLater('callAt', [...persisted.values()], 0)
        }
    })
}

/** 查询条件（不含分页、时间范围）按键名排序后拼成记录的键 */
export function incrementalKey(name: string, query: ApiData): string {
    const params = Object.keys(query)
        .filter(key => !['page', 'pagesize', 'timerange'].includes(key))
        .sort()
        .map(key => `${key}=${JSON.stringify(query[key])}`)
    return `${name}::${params.join('&')}`
}

export function incremental(
    name: string,
    query: ApiData = {},
    cacheKey?: IdbKey,
): {query: ApiData, save: (page: IncrementalPage) => number[]} {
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
                const next: CallAt = {
                    key,
                    updated: total > 0 ? startedAt : record.updated,
                    deleted: deleted.length > 0 ? startedAt : record.deleted,
                }
                records.set(key, next)
                persistRecord(next, cacheKey)
            }
            return deleted
        },
    }
}

/** 清掉某类接口的全部记录（下次全量拉取），如切换负责人视角或本地缓存为空自愈时 */
export function resetIncremental(name: string): void {
    let changed = false
    for (const key of records.keys()) {
        if (key.startsWith(`${name}::`)) {
            records.delete(key)
            changed = true
        }
    }
    let persistedChanged = false
    for (const key of persisted.keys()) {
        if (key.startsWith(`${name}::`)) {
            persisted.delete(key)
            persistedChanged = true
        }
    }
    if (changed || persistedChanged) {
        // 不递增全局 epoch，避免重置 tasks 时误伤正在等待落盘的 projects/dialogs 游标；
        // 当前前缀的在途 persistRecord 会因 records.get(key) !== record 自动放弃写回。
        if (!isSecondaryPage()) {
            idbSaveLater('callAt', [...persisted.values()])
        }
    }
}
