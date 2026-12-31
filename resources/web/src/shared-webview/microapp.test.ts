import {createPinia, setActivePinia} from 'pinia'
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {ref} from 'vue'
import {ApiError} from '@/api/client'
import type {MicroAppMenu} from '@/microapp/menus'

const apiGet = vi.hoisted(() => vi.fn())
const apiPost = vi.hoisted(() => vi.fn())
const openMicroApp = vi.hoisted(() => vi.fn())
const alertApiError = vi.hoisted(() => vi.fn())
const mockState = vi.hoisted(() => ({userId: 7}))
const appAiHidden = ref(false)

vi.mock('@/api/client', async importOriginal => ({
    ...await importOriginal<typeof import('@/api/client')>(),
    get: apiGet,
    post: apiPost,
}))
vi.mock('@/api/feedback', () => ({alertApiError}))
vi.mock('@/microapp/host', () => ({openMicroApp}))
vi.mock('@/user/store', () => ({
    useUserStore: () => ({
        get userId() {
            return mockState.userId
        },
    }),
}))
vi.mock('@/system/settings', () => ({
    useSystemStore: () => ({
        get appAiHidden() {
            return appAiHidden.value
        },
    }),
}))

import {useAppSortStore} from '@/application/sorts'
import {useMicroAppStore} from '@/microapp/store'
import {microAppHandlers} from './microapp'

function makeMenu(
    name: string,
    overrides: Partial<MicroAppMenu> = {},
): MicroAppMenu {
    const [id = '', key = ''] = name.split(':')
    return {
        id,
        key,
        name,
        label: `${name} 标题`,
        icon: `${name}.svg`,
        url: `apps/${id}/`,
        location: 'application',
        presentation: 'page',
        chrome: 'default',
        popout: true,
        external: false,
        badge_clear_on_open: false,
        categories: [],
        custom: false,
        origins: [],
        ...overrides,
    }
}

beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    mockState.userId = 7
    appAiHidden.value = false
})

describe('microApp.favorited', () => {
    it('仅应用中心「常用」区微应用（含外部应用、自定义应用）支持收藏；管理员、侧栏、无位置临时页、隐藏 AI 均不支持', async () => {
        const microApps = useMicroAppStore()
        microApps.ids = ['okr', 'ext', 'custom', 'appstore', 'ai']
        microApps.menus = [
            makeMenu('okr:main', {location: 'application'}),
            makeMenu('ext:home', {location: 'application', external: true}),
            makeMenu('custom:link', {location: 'application', external: true, custom: true}),
            makeMenu('appstore:store', {location: 'application/admin'}),
            makeMenu('okr:sidebar', {location: 'main/menu'}),
            makeMenu('okr:detail', {location: undefined}),
            makeMenu('ai:chat', {location: 'application'}),
        ]
        apiGet.mockResolvedValue({data: {sorts: {favorites: ['micro:okr:main'], base: [], admin: []}}})

        const handlers = microAppHandlers()

        await expect(handlers['microApp.favorited']({name: 'okr:main'})).resolves.toEqual({supported: true, favorited: true})
        await expect(handlers['microApp.favorited']({name: 'ext:home'})).resolves.toEqual({supported: true, favorited: false})
        await expect(handlers['microApp.favorited']({name: 'custom:link'})).resolves.toEqual({supported: true, favorited: false})
        await expect(handlers['microApp.favorited']({name: 'ai:chat'})).resolves.toEqual({supported: true, favorited: false})
        // 首次加载后已缓存，后续查询不重复发请求
        expect(apiGet).toHaveBeenCalledTimes(1)
        expect(apiGet).toHaveBeenCalledWith('users/appsort')

        await expect(handlers['microApp.favorited']({name: 'appstore:store'})).resolves.toEqual({supported: false, favorited: false})
        await expect(handlers['microApp.favorited']({name: 'okr:sidebar'})).resolves.toEqual({supported: false, favorited: false})
        await expect(handlers['microApp.favorited']({name: 'okr:detail'})).resolves.toEqual({supported: false, favorited: false})
        await expect(handlers['microApp.favorited']({name: 'unknown:app'})).resolves.toEqual({supported: false, favorited: false})
        await expect(handlers['microApp.favorited']({name: ''})).resolves.toEqual({supported: false, favorited: false})

        // 系统隐藏 AI 入口时，AI 微应用同样不支持收藏
        appAiHidden.value = true
        await expect(handlers['microApp.favorited']({name: 'ai:chat'})).resolves.toEqual({supported: false, favorited: false})
    })

    it('不支持收藏的应用不触发 users/appsort 请求', async () => {
        const microApps = useMicroAppStore()
        microApps.menus = [makeMenu('appstore:store', {location: 'application/admin'})]

        const handlers = microAppHandlers()
        await expect(handlers['microApp.favorited']({name: 'appstore:store'})).resolves.toEqual({supported: false, favorited: false})
        expect(apiGet).not.toHaveBeenCalled()
    })
})

describe('microApp.favorite', () => {
    it('切换收藏同步调用 users/appsort/save 并更新 Pinia store（支持与 Web 应用中心双向同步）', async () => {
        const microApps = useMicroAppStore()
        microApps.menus = [makeMenu('okr:main', {location: 'application'})]
        apiGet.mockResolvedValue({
            data: {sorts: {favorites: ['system:calendar'], base: ['micro:okr:main'], admin: ['micro:appstore:store']}},
        })
        apiPost.mockImplementation(async (_url: string, body: {sorts: unknown}) => ({data: {sorts: body.sorts}, msg: 'ok'}))

        const handlers = microAppHandlers()
        const sorts = useAppSortStore()

        // 收藏：未加载时先 load，再将 micro:okr:main 置顶插入 favorites，保留原有 base / admin / favorites
        await expect(handlers['microApp.favorite']({name: 'okr:main'})).resolves.toEqual({supported: true, favorited: true})
        expect(apiGet).toHaveBeenCalledTimes(1)
        expect(apiPost).toHaveBeenCalledWith('users/appsort/save', {
            sorts: {
                favorites: ['micro:okr:main', 'system:calendar'],
                base: ['micro:okr:main'],
                admin: ['micro:appstore:store'],
            },
        })
        expect(sorts.isFavorite('micro:okr:main')).toBe(true)

        // 取消收藏：从 favorites 移除并实时同步 store
        await expect(handlers['microApp.favorite']({name: 'okr:main'})).resolves.toEqual({supported: true, favorited: false})
        expect(apiPost).toHaveBeenLastCalledWith('users/appsort/save', {
            sorts: {
                favorites: ['system:calendar'],
                base: ['micro:okr:main'],
                admin: ['micro:appstore:store'],
            },
        })
        expect(sorts.isFavorite('micro:okr:main')).toBe(false)
        await expect(handlers['microApp.favorited']({name: 'okr:main'})).resolves.toEqual({supported: true, favorited: false})
    })

    it('不支持收藏的应用直接返回 supported: false，不调用保存接口', async () => {
        const microApps = useMicroAppStore()
        microApps.menus = [makeMenu('appstore:store', {location: 'application/admin'})]

        const handlers = microAppHandlers()
        await expect(handlers['microApp.favorite']({name: 'appstore:store'})).resolves.toEqual({supported: false, favorited: false})
        expect(apiGet).not.toHaveBeenCalled()
        expect(apiPost).not.toHaveBeenCalled()
    })

    it('保存失败时保留 store 原状态、不弹网页错误框，并原样透传 ApiError（含 handled 标记）给原生', async () => {
        const microApps = useMicroAppStore()
        microApps.menus = [makeMenu('okr:main', {location: 'application'})]
        apiGet.mockResolvedValue({data: {sorts: {favorites: [], base: [], admin: []}}})

        const handlers = microAppHandlers()
        const sorts = useAppSortStore()

        const businessError = new ApiError(0, '保存失败', {}, false)
        apiPost.mockRejectedValueOnce(businessError)
        await expect(handlers['microApp.favorite']({name: 'okr:main'})).rejects.toBe(businessError)
        expect(sorts.isFavorite('micro:okr:main')).toBe(false)
        expect(alertApiError).not.toHaveBeenCalled()

        const handledError = new ApiError(-1, '请登录后继续...', {}, true)
        apiPost.mockRejectedValueOnce(handledError)
        await expect(handlers['microApp.favorite']({name: 'okr:main'})).rejects.toBe(handledError)
        expect(sorts.isFavorite('micro:okr:main')).toBe(false)
        expect(alertApiError).not.toHaveBeenCalled()
    })
})

describe('microApp.open', () => {
    it('转发打开应用请求到 openMicroApp', () => {
        const handlers = microAppHandlers()
        expect(handlers['microApp.open']({id: 'okr', key: 'main'})).toBe(true)
        expect(openMicroApp).toHaveBeenCalledWith({id: 'okr', key: 'main'})
    })
})
