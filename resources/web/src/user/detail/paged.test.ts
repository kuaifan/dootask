import {describe, expect, it, vi} from 'vitest'
import {usePagedList} from './paged'

vi.mock('@/api/feedback', () => ({alertApiError: vi.fn()}))

function page(items: number[], next: boolean) {
    return {data: items, current_page: 1, next_page_url: next ? 'next' : null}
}

describe('usePagedList', () => {
    it('load 取第 1 页，more 追加下一页', async () => {
        const fetch = vi.fn((n: number) => Promise.resolve(n === 1 ? page([1, 2], true) : page([3], false)))
        const list = usePagedList(fetch)
        await list.load()
        expect(list.list).toEqual([1, 2])
        expect(list.hasMore).toBe(true)
        expect(list.loaded).toBe(true)
        await list.more()
        expect(fetch).toHaveBeenLastCalledWith(2)
        expect(list.list).toEqual([1, 2, 3])
        expect(list.hasMore).toBe(false)
    })

    it('重新 load 时作废之前没回来的请求', async () => {
        let resolveOld: (value: ReturnType<typeof page>) => void = () => {}
        const fetch = vi.fn()
            .mockReturnValueOnce(new Promise(resolve => resolveOld = resolve))
            .mockResolvedValueOnce(page([9], false))
        const list = usePagedList<number>(fetch)
        const first = list.load()
        await list.load()
        resolveOld(page([1], true))
        await first
        expect(list.list).toEqual([9])
        expect(list.loading).toBe(false)
    })
})
