import {beforeEach, describe, expect, it, vi} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import type {ProactiveToday} from '@/ai/proactive'

const mocks = vi.hoisted(() => ({
    now: '2026-12-03 09:30:00',
    idb: new Map<string, unknown>(),
    cacheReaders: [] as Array<() => void | Promise<void>>,
    loadProactiveToday: vi.fn<() => Promise<ProactiveToday>>(),
}))

vi.mock('@/system/server-time', () => ({
    serverNow: () => dayjs(mocks.now),
}))

vi.mock('@/storage/idb', () => ({
    idbGet: vi.fn(async (key: string) => mocks.idb.get(key)),
    idbSet: vi.fn(async (key: string, value: unknown) => {
        mocks.idb.set(key, value)
    }),
}))

vi.mock('@/app/cache', () => ({
    onCacheRead: (reader: () => void | Promise<void>) => {
        mocks.cacheReaders.push(reader)
    },
}))

vi.mock('@/ai/proactive', () => ({
    loadProactiveToday: mocks.loadProactiveToday,
}))

import {idbSet} from '@/storage/idb'
import {aiToday, refreshAiToday} from './ai-today'

const SENT: ProactiveToday = {
    state: 'sent',
    headline: '今天有 2 项到期任务',
    counts: {tasks: 2, overdue: 0, mentions: 1, todos: 3},
    dialog_id: 10,
    msg_id: 99,
}

const OFF: ProactiveToday = {state: 'off'}

async function runCacheRead() {
    await Promise.all(mocks.cacheReaders.map(reader => reader()))
}

describe('dashboard/ai-today', () => {
    beforeEach(async () => {
        mocks.now = '2026-12-03 09:30:00'
        mocks.idb.clear()
        mocks.loadProactiveToday.mockReset()
        vi.mocked(idbSet).mockClear()
        await runCacheRead()
    })

    it('启动读缓存立即恢复当天简报，旧日期缓存自动忽略', async () => {
        mocks.idb.set('dashboardAiToday', {date: '2026-12-03', data: SENT})
        await runCacheRead()
        expect(aiToday.value).toEqual(SENT)

        mocks.idb.set('dashboardAiToday', {date: '2026-12-02', data: SENT})
        await runCacheRead()
        expect(aiToday.value).toEqual({state: 'hidden'})
    })

    it('刷新成功后写入当日缓存，同小时不重复请求，跨小时或强制刷新会重拉且相同数据不重复赋值写库', async () => {
        mocks.loadProactiveToday.mockResolvedValue(SENT)

        await refreshAiToday()
        const firstRef = aiToday.value
        expect(firstRef).toEqual(SENT)
        expect(mocks.idb.get('dashboardAiToday')).toEqual({date: '2026-12-03', data: SENT})
        expect(mocks.loadProactiveToday).toHaveBeenCalledTimes(1)
        expect(idbSet).toHaveBeenCalledTimes(1)

        // 同小时非强制调用直接复用
        await refreshAiToday()
        expect(mocks.loadProactiveToday).toHaveBeenCalledTimes(1)

        // 强制刷新返回相同数据时跳过赋值和写库
        await refreshAiToday(true)
        expect(mocks.loadProactiveToday).toHaveBeenCalledTimes(2)
        expect(aiToday.value).toBe(firstRef)
        expect(idbSet).toHaveBeenCalledTimes(1)

        // 跨小时自动重拉
        mocks.now = '2026-12-03 10:00:00'
        await refreshAiToday()
        expect(mocks.loadProactiveToday).toHaveBeenCalledTimes(3)
        expect(aiToday.value).toBe(firstRef)
        expect(idbSet).toHaveBeenCalledTimes(1)
    })

    it('跨天刷新请求期间不先清空，返回同状态时不改引用仅更新缓存日期', async () => {
        mocks.idb.set('dashboardAiToday', {date: '2026-12-03', data: OFF})
        await runCacheRead()
        const beforeRef = aiToday.value

        let resolveNext!: (value: ProactiveToday) => void
        mocks.loadProactiveToday.mockImplementationOnce(() => new Promise(resolve => {
            resolveNext = resolve
        }))

        mocks.now = '2026-12-04 09:00:00'
        const pending = refreshAiToday()
        // 请求发出期间仍保持当前展示，不先闪成 hidden
        expect(aiToday.value).toBe(beforeRef)

        resolveNext({state: 'off'})
        await pending
        expect(aiToday.value).toBe(beforeRef)
        expect(mocks.idb.get('dashboardAiToday')).toEqual({date: '2026-12-04', data: OFF})
    })

    it('已有当天缓存时网络失败保留原展示，跨天失败才回落隐藏', async () => {
        mocks.idb.set('dashboardAiToday', {date: '2026-12-03', data: SENT})
        await runCacheRead()

        mocks.loadProactiveToday.mockRejectedValueOnce(new Error('network'))
        await refreshAiToday(true)
        expect(aiToday.value).toEqual(SENT)

        // 跨天且接口失败时不再保留昨天简报
        mocks.now = '2026-12-04 08:00:00'
        mocks.loadProactiveToday.mockRejectedValueOnce(new Error('network'))
        await refreshAiToday()
        expect(aiToday.value).toEqual({state: 'hidden'})
    })
})
