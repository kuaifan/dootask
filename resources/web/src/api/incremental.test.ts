import 'fake-indexeddb/auto'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {idbClear, idbGet, idbSaveLater} from '@/storage/idb'
import {incremental, resetIncremental} from './incremental'

declare module '@/storage/idb' {
    interface IdbSchema {
        testIncCache: number[]
        testIncCacheB: number[]
    }
}

beforeEach(async () => {
    await idbClear()
    resetIncremental('projects')
    resetIncremental('dialogs')
})

afterEach(() => {
    vi.useRealTimers()
})

describe('incremental', () => {
    it('指定 cacheKey 时，callAt 必须等业务缓存落盘后再写入，不能提前写库', async () => {
        idbSaveLater('testIncCache', [1, 2, 3], 120)
        const sync = incremental('projects', {}, 'testIncCache')
        sync.save({total: 3, current_page: 1})

        // 业务缓存尚未落盘前（> 旧默认 100ms 延迟前），callAt 也不得提前落盘
        await new Promise(resolve => setTimeout(resolve, 60))
        expect(await idbGet('testIncCache')).toBeUndefined()
        expect(await idbGet('callAt')).toBeUndefined()

        // 等业务缓存落盘后，两者都已写入 IndexedDB
        await vi.waitFor(async () => {
            expect(await idbGet('testIncCache')).toEqual([1, 2, 3])
            const saved = await idbGet('callAt')
            expect(saved?.some(item => item.key === 'projects::' && item.updated > 0)).toBe(true)
        }, {timeout: 1000})
    })

    it('等待业务缓存期间如果 resetIncremental，不会把旧游标写回', async () => {
        idbSaveLater('testIncCache', [1], 80)
        const sync = incremental('projects', {}, 'testIncCache')
        sync.save({total: 1, current_page: 1})

        // 在业务缓存还没落盘前重置游标
        await new Promise(resolve => setTimeout(resolve, 20))
        resetIncremental('projects')

        await vi.waitFor(async () => {
            expect(await idbGet('testIncCache')).toEqual([1])
        }, {timeout: 1000})
        await new Promise(resolve => setTimeout(resolve, 150))

        const saved = await idbGet('callAt') ?? []
        expect(saved.some(item => item.key === 'projects::')).toBe(false)
    })

    it('不同 store 的缓存互相独立：A 落盘不会把尚未落盘的 B 游标提前写入', async () => {
        idbSaveLater('testIncCache', [1], 30)
        incremental('projects', {}, 'testIncCache').save({total: 1, current_page: 1})

        idbSaveLater('testIncCacheB', [2], 180)
        incremental('dialogs', {}, 'testIncCacheB').save({total: 1, current_page: 1})

        await vi.waitFor(async () => {
            const saved = await idbGet('callAt') ?? []
            expect(saved.some(item => item.key === 'projects::')).toBe(true)
        }, {timeout: 1000})

        // 此时 B 的业务缓存还没落盘，callAt 中绝不能提前包含 dialogs::
        expect(await idbGet('testIncCacheB')).toBeUndefined()
        const mid = await idbGet('callAt') ?? []
        expect(mid.some(item => item.key === 'dialogs::')).toBe(false)

        // 等 B 落盘后，dialogs:: 才写入 callAt
        await vi.waitFor(async () => {
            expect(await idbGet('testIncCacheB')).toEqual([2])
            const finalSaved = await idbGet('callAt') ?? []
            expect(finalSaved.some(item => item.key === 'dialogs::')).toBe(true)
        }, {timeout: 1000})
    })

    it('resetIncremental 只影响对应前缀，不误伤其他正在等待落盘的 store 游标', async () => {
        idbSaveLater('testIncCache', [1], 80)
        incremental('dialogs', {}, 'testIncCache').save({total: 1, current_page: 1})

        // 另一领域重置游标不应取消 dialogs 的在途落盘
        incremental('tasks').save({total: 1, current_page: 1})
        resetIncremental('tasks')

        await vi.waitFor(async () => {
            expect(await idbGet('testIncCache')).toEqual([1])
            const saved = await idbGet('callAt') ?? []
            expect(saved.some(item => item.key === 'dialogs::')).toBe(true)
            expect(saved.some(item => item.key === 'tasks::')).toBe(false)
        }, {timeout: 1000})
    })

    it('resetIncremental 只清对应前缀的游标', () => {
        const p = incremental('projects')
        p.save({total: 5, current_page: 1})
        const d = incremental('dialogs')
        d.save({total: 2, current_page: 1})

        resetIncremental('projects')
        expect(incremental('projects').query['timerange']).toBe('0,0')
        expect(incremental('dialogs').query['timerange']).not.toBe('0,0')
    })
})
