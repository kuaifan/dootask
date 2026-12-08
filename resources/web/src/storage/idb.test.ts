import 'fake-indexeddb/auto'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {reactive, ref} from 'vue'
import {idbCheck, idbClear, idbDelete, idbGet, idbSaveLater, idbSet, idbWhenSaved} from './idb'

declare module './idb' {
    interface IdbSchema {
        testA: string
        testB: {n: number}
        testC: number[]
        testD: {list: number[], items: {n: number}[]}
    }
}

beforeEach(async () => {
    await idbClear()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('idb', () => {
    it('读写删', async () => {
        expect(await idbGet('testA')).toBeUndefined()
        await idbSet('testA', 'x')
        await idbSet('testB', {n: 1})
        expect(await idbGet('testA')).toBe('x')
        expect(await idbGet('testB')).toEqual({n: 1})
        await idbDelete('testA')
        expect(await idbGet('testA')).toBeUndefined()
    })

    it('存响应式数据（嵌套的数组、对象也是代理）', async () => {
        const state = ref({list: [1, 2], items: [{n: 1}]})
        await idbSet('testD', state.value)
        expect(await idbGet('testD')).toEqual({list: [1, 2], items: [{n: 1}]})
        const users = reactive(new Map([[1, {n: 1}]]))
        await idbSet('testB', [...users.values()][0]!)
        expect(await idbGet('testB')).toEqual({n: 1})
    })

    it('清空时保留指定键', async () => {
        await idbSet('testA', 'keep')
        await idbSet('testB', {n: 2})
        await idbClear(['testA'])
        expect(await idbGet('testA')).toBe('keep')
        expect(await idbGet('testB')).toBeUndefined()
    })

    it('延迟写入只保留最后一次，直接写入会取消待写', async () => {
        vi.useFakeTimers()
        idbSaveLater('testC', [1])
        idbSaveLater('testC', [1, 2])
        await vi.advanceTimersByTimeAsync(100)
        vi.useRealTimers()
        await vi.waitFor(async () => expect(await idbGet('testC')).toEqual([1, 2]))

        vi.useFakeTimers()
        idbSaveLater('testC', [9])
        vi.useRealTimers()
        await idbSet('testC', [3])
        await new Promise(resolve => setTimeout(resolve, 150))
        expect(await idbGet('testC')).toEqual([3])
    })

    it('读取旧版 localforage 写入的数据（同库同表，值为结构化克隆）', async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('DooTask')
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
        })
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('common', 'readwrite')
            tx.objectStore('common').put('https://old.example.com/api/', 'testA')
            tx.oncomplete = () => resolve()
            tx.onerror = () => reject(tx.error)
        })
        db.close()
        expect(await idbGet('testA')).toBe('https://old.example.com/api/')
    })

    it('idbWhenSaved 等待延迟写入（含被续期与事务期间新排写入）真正落盘后才返回', async () => {
        idbSaveLater('testC', [1], 40)
        setTimeout(() => idbSaveLater('testC', [1, 2], 40), 20)
        await idbWhenSaved('testC')
        expect(await idbGet('testC')).toEqual([1, 2])

        // 模拟第一轮写入事务进行中又触发了新一轮延迟写入，不能挂起
        idbSaveLater('testC', [3], 10)
        const waiter = idbWhenSaved('testC')
        await new Promise(resolve => setTimeout(resolve, 10))
        idbSaveLater('testC', [4], 20)
        await waiter
        expect(await idbGet('testC')).toEqual([4])
    })

    it('可用性检查（含挂起超时返回 false）', async () => {
        expect(await idbCheck()).toBe(true)

        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        // 模拟 iOS 后台恢复后事务/打开永久挂起：触发 InvalidStateError 清空连接后 open 永不回调
        vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => {
            throw new DOMException('closed', 'InvalidStateError')
        })
        vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => ({} as IDBOpenDBRequest))
        try {
            expect(await idbCheck(30)).toBe(false)
            expect(warn).toHaveBeenCalled()
        } finally {
            vi.restoreAllMocks()
        }
        // 超时后已重置连接，下一次检查可正常恢复
        expect(await idbCheck()).toBe(true)
    })
})
