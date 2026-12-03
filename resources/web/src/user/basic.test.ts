import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {get} from '@/api/client'
import {useUserBasicStore} from './basic'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
}))

beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(get).mockReset()
})

describe('useUserBasicStore.load', () => {
    it('没有缓存时等查询结果，同一批合并成一次请求', async () => {
        vi.mocked(get).mockResolvedValue({data: [{userid: 2, nickname: '张三'}], msg: ''})
        const store = useUserBasicStore()
        const [a, b] = await Promise.all([store.load(2), store.load(3)])
        expect(get).toHaveBeenCalledTimes(1)
        expect(a?.nickname).toBe('张三')
        // 查不到的用户也记下来
        expect(b).toEqual({userid: 3, email: ''})
    })

    it('有缓存直接返回；请求失败时返回空', async () => {
        const store = useUserBasicStore()
        store.save({userid: 2, nickname: '张三'})
        vi.mocked(get).mockRejectedValue(new Error('x'))
        expect((await store.load(2))?.nickname).toBe('张三')
        expect(await store.load(4)).toBeUndefined()
    })
})
