import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {useUserStore} from '@/user/store'

async function freshModule() {
    vi.resetModules()
    return await import('./basic-data')
}

function login() {
    const user = useUserStore()
    user.info = {...user.info, userid: 1, token: 't'}
}

beforeEach(() => {
    setActivePinia(createPinia())
})

describe('basic-data', () => {
    it('未登录不拉取', async () => {
        const {loadBasicData, onBasicData} = await freshModule()
        const loader = vi.fn()
        onBasicData(loader)
        loadBasicData()
        await Promise.resolve()
        expect(loader).not.toHaveBeenCalled()
    })

    it('登录后拉取已登记的，同一秒内只拉一次', async () => {
        const {loadBasicData, onBasicData} = await freshModule()
        const loader = vi.fn()
        onBasicData(loader)
        login()
        loadBasicData()
        loadBasicData()
        await vi.waitFor(() => expect(loader).toHaveBeenCalledTimes(1))
    })

    it('拉过一轮之后才登记的（懒加载的领域模块）马上补拉', async () => {
        const {loadBasicData, onBasicData} = await freshModule()
        const early = vi.fn()
        onBasicData(early)
        expect(early).not.toHaveBeenCalled()
        login()
        loadBasicData()
        const late = vi.fn()
        onBasicData(late)
        await vi.waitFor(() => expect(late).toHaveBeenCalledTimes(1))
        expect(early).toHaveBeenCalledTimes(1)
    })
})
