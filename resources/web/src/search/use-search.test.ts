import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {nextTick, ref} from 'vue'
import {formatActivity, searchSources, type SearchItem, type SearchType} from './sources'
import {useSearch} from './use-search'
import {dayjs} from '@/utils/dayjs'

function fakeItems(type: SearchType, key: string, count: number): SearchItem[] {
    return Array.from({length: count}, (_, index) => ({
        key, type, uid: String(index), id: index, title: `${type}${index}`, desc: '', activity: '',
        icon: {kind: 'task'}, tags: [], raw: {},
    }) as unknown as SearchItem)
}

const flush = async () => {
    await vi.advanceTimersByTimeAsync(0)
    await nextTick()
}

describe('useSearch', () => {
    const calls: [SearchType, string, number][] = []

    beforeEach(() => {
        vi.useFakeTimers()
        calls.length = 0
        const counts: Record<SearchType, number> = {task: 12, project: 0, message: 2, contact: 0, file: 0}
        for (const type of Object.keys(counts) as SearchType[]) {
            vi.spyOn(searchSources, type).mockImplementation(async (key, take) => {
                calls.push([type, key, take])
                return fakeItems(type, key, Math.min(counts[type], take))
            })
        }
    })

    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('防抖 500ms 后五类一起搜，每类 10 条', async () => {
        const search = useSearch(ref(10), ref(false))
        search.keyword.value = 'a'
        await nextTick()
        search.keyword.value = 'ab'
        await nextTick()
        expect(search.searching.value).toBe(true)
        await vi.advanceTimersByTimeAsync(499)
        expect(calls).toHaveLength(0)
        await vi.advanceTimersByTimeAsync(1)
        await flush()
        expect(calls.map(([type, key, take]) => `${type}:${key}:${take}`)).toEqual([
            'task:ab:10', 'project:ab:10', 'message:ab:10', 'contact:ab:10', 'file:ab:10',
        ])
        expect(search.tagTypes.value).toEqual(['task', 'message'])
        expect(search.groups.value.map(group => [group.type, group.items.length, group.more])).toEqual([['task', 10, true], ['message', 2, false]])
    })

    it('全部下按限制截断；选中类型补搜 50 条且不截断', async () => {
        const search = useSearch(ref(3), ref(false))
        search.keyword.value = 'x'
        await vi.advanceTimersByTimeAsync(500)
        await flush()
        expect(search.groups.value[1]).toMatchObject({type: 'message', more: false})
        expect(search.groups.value[0]?.items).toHaveLength(3)

        search.action.value = 'task'
        await flush()
        expect(calls.at(-1)).toEqual(['task', 'x', 50])
        expect(search.groups.value).toHaveLength(1)
        expect(search.groups.value[0]?.items).toHaveLength(12)
    })

    it('换关键词时类型栏不动，结果确定后才更新；选中的类型没结果时回到全部', async () => {
        const search = useSearch(ref(10), ref(false))
        search.keyword.value = 'x'
        await vi.advanceTimersByTimeAsync(500)
        await flush()
        search.action.value = 'message'
        await flush()

        vi.mocked(searchSources.message).mockResolvedValue([])
        search.keyword.value = 'y'
        await nextTick()
        expect(search.tagTypes.value).toEqual(['task', 'message'])
        await vi.advanceTimersByTimeAsync(500)
        await flush()
        expect(search.tagTypes.value).toEqual(['task'])
        expect(search.action.value).toBe('')
    })

    it('reset 清空', async () => {
        const search = useSearch(ref(10), ref(false))
        search.keyword.value = 'x'
        await vi.advanceTimersByTimeAsync(500)
        await flush()
        search.reset()
        await nextTick()
        expect(search.items.value).toHaveLength(0)
        expect(search.tagTypes.value).toEqual([])
    })

    it('hideAiBot 时去掉 AI 机器人单聊', async () => {
        const hide = ref(false)
        vi.spyOn(searchSources, 'message').mockImplementation(async key => [
            {...fakeItems('message', key, 1)[0]!, uid: 'bot', raw: {type: 'user', bot: 1, email: 'ai-openai@bot.system'}},
            {...fakeItems('message', key, 1)[0]!, uid: 'user', raw: {type: 'user', bot: 0, email: 'a@b.c'}},
        ] as SearchItem[])
        const search = useSearch(ref(10), hide)
        search.keyword.value = 'x'
        await vi.advanceTimersByTimeAsync(500)
        await flush()
        const messageUids = () => search.items.value.filter(item => item.type === 'message').map(item => item.uid)
        expect(messageUids()).toEqual(['bot', 'user'])
        hide.value = true
        expect(messageUids()).toEqual(['user'])
    })
})

describe('formatActivity', () => {
    it('今天、今年、更早', () => {
        const now = dayjs('2026-11-15 10:00:00')
        expect(formatActivity('2026-11-15 08:05:00', now)).toBe('08:05')
        expect(formatActivity('2026-03-02 08:05:00', now)).toBe('03/02')
        expect(formatActivity('2025-03-02 08:05:00', now)).toBe('2025/03/02')
        expect(formatActivity('', now)).toBe('')
    })
})
