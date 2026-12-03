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

import {aiToday, refreshAiToday} from './ai-today'

const SENT: ProactiveToday = {
    state: 'sent',
    headline: '今天有 2 项到期任务',
    counts: {tasks: 2, overdue: 0, mentions: 1, todos: 3},
    dialog_id: 10,
    msg_id: 99,
}

async function runCacheRead() {
    await Promise.all(mocks.cacheReaders.map(reader => reader()))
}

describe('dashboard/ai-today', () => {
    beforeEach(async () => {
        mocks.now = '2026-12-03 09:30:00'
        mocks.idb.clear()
        mocks.loadProactiveToday.mockReset()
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

    it('刷新成功后写入当日缓存，同小时不重复请求，跨小时或强制刷新会重拉', async () => {
        mocks.loadProactiveToday.mockResolvedValue(SENT)

        await refreshAiToday()
        expect(aiToday.value).toEqual(SENT)
        expect(mocks.idb.get('dashboardAiToday')).toEqual({date: '2026-12-03', data: SENT})
        expect(mocks.loadProactiveToday).toHaveBeenCalledTimes(1)

        // 同小时非强制调用直接复用
        await refreshAiToday()
        expect(mocks.loadProactiveToday).toHaveBeenCalledTimes(1)

        // 强制刷新重拉
        await refreshAiToday(true)
        expect(mocks.loadProactiveToday).toHaveBeenCalledTimes(2)

        // 跨小时自动重拉
        mocks.now = '2026-12-03 10:00:00'
        await refreshAiToday()
        expect(mocks.loadProactiveToday).toHaveBeenCalledTimes(3)
    })

    it('已有当天缓存时网络失败保留原展示，跨天则清空旧简报', async () => {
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
