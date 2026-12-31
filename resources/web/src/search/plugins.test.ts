import {afterEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {get} from '@/api/client'
import {useUserStore} from '@/user/store'
import {
    clearPluginSearchProviders,
    pluginProvidersLoaded,
    refreshPluginSearchProviders,
    restorePluginSearchProviders,
    syncPluginSearchProviders,
    type PluginSearchProviderMeta,
} from './plugins'
import {searchProviders} from './sources'

vi.mock('@/api/client', () => ({
    get: vi.fn(),
}))

vi.mock('@/platform/url', () => ({
    apiUrl: (path: string) => `https://host/${path.replace(/^\.\.\//, '')}`,
}))

const WIKI_META: PluginSearchProviderMeta = {
    id: 'plugin:community_kuaifan_wiki:docs',
    app_id: 'community_kuaifan_wiki',
    key: 'docs',
    name: '团队知识库',
    icon: 'appstore/api/v1/asset/community_kuaifan_wiki/logo.svg',
    menu_key: 'home',
    order: 100,
    in_app_search: false,
}

describe('syncPluginSearchProviders', () => {
    afterEach(() => {
        clearPluginSearchProviders()
        localStorage.clear()
        vi.restoreAllMocks()
    })

    it('按清单动态注册插件搜索源，代理查询并透传深链 query，重新同步时自动替换旧源', async () => {
        syncPluginSearchProviders([WIKI_META])

        const provider = searchProviders.value.find(item => item.type === 'plugin:community_kuaifan_wiki:docs')
        expect(provider).toBeDefined()
        expect(provider?.translated).toBe(true)
        expect(provider?.mode).toBe('async')
        expect(provider?.appId).toBe('community_kuaifan_wiki')
        expect(provider?.icon).toBe('https://host/appstore/api/v1/asset/community_kuaifan_wiki/logo.svg')
        expect(provider?.onDemand).toBe(true)

        vi.mocked(get).mockResolvedValueOnce({
            msg: 'success',
            data: {
                entries: [
                    {
                        id: 'doc_42',
                        title: '发版 SOP',
                        desc: '发布前检查清单',
                        activity: '2026-12-28 10:00:00',
                        icon: '',
                        tags: [{name: '研发 SOP', tone: 'info'}],
                        open: {key: 'home', query: {space_id: 'sp_1', doc_id: 'doc_42'}},
                    },
                ],
                isPaginated: false,
                cursor: null,
            },
        })

        const controller = new AbortController()
        const items = await provider!.search('SOP', 10, controller.signal)
        expect(get).toHaveBeenCalledWith(
            'search/plugin',
            {appid: 'community_kuaifan_wiki', provider: 'docs', key: 'SOP', take: 10},
            {signal: controller.signal, spinner: false, checkNetwork: false},
        )
        expect(items).toEqual([
            {
                key: 'SOP',
                type: 'plugin:community_kuaifan_wiki:docs',
                uid: 'doc_42',
                id: 0,
                title: '发版 SOP',
                desc: '发布前检查清单',
                activity: '2026-12-28 10:00:00',
                icon: {kind: 'app', icon: 'https://host/appstore/api/v1/asset/community_kuaifan_wiki/logo.svg'},
                tags: [{name: '研发 SOP', tone: 'info'}],
                raw: {appId: 'community_kuaifan_wiki', key: 'home', query: {space_id: 'sp_1', doc_id: 'doc_42'}},
            },
        ])

        // 重新同步为空列表后，旧源应被清除
        syncPluginSearchProviders([])
        expect(searchProviders.value.find(item => item.type === 'plugin:community_kuaifan_wiki:docs')).toBeUndefined()
    })

    it('refreshPluginSearchProviders 持久化缓存并去重并发请求，冷启动可同步恢复', async () => {
        setActivePinia(createPinia())
        useUserStore().info = {userid: 7, token: 'tok'}
        vi.mocked(get).mockResolvedValueOnce({msg: 'ok', data: [WIKI_META]})

        // 并发调用只发一次请求
        await Promise.all([refreshPluginSearchProviders(), refreshPluginSearchProviders()])
        expect(get).toHaveBeenCalledTimes(1)
        expect(pluginProvidersLoaded.value).toBe(true)
        expect(searchProviders.value.some(item => item.type === WIKI_META.id)).toBe(true)

        // 模拟冷启动：内存清空但 localStorage 留有缓存
        clearPluginSearchProviders()
        expect(pluginProvidersLoaded.value).toBe(false)
        expect(searchProviders.value.some(item => item.type === WIKI_META.id)).toBe(false)

        expect(restorePluginSearchProviders()).toBe(true)
        expect(searchProviders.value.some(item => item.type === WIKI_META.id)).toBe(true)

        // 清缓存后 force 恢复会清除旧注册源
        localStorage.clear()
        expect(restorePluginSearchProviders(true)).toBe(false)
        expect(searchProviders.value.some(item => item.type === WIKI_META.id)).toBe(false)
    })
})
