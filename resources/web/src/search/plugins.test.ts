import {afterEach, describe, expect, it, vi} from 'vitest'
import {get} from '@/api/client'
import {clearPluginSearchProviders, syncPluginSearchProviders} from './plugins'
import {searchProviders} from './sources'

vi.mock('@/api/client', () => ({
    get: vi.fn(),
}))

vi.mock('@/platform/url', () => ({
    apiUrl: (path: string) => `https://host/${path.replace(/^\.\.\//, '')}`,
}))

describe('syncPluginSearchProviders', () => {
    afterEach(() => {
        clearPluginSearchProviders()
        vi.restoreAllMocks()
    })

    it('按清单动态注册插件搜索源，代理查询并透传深链 query，重新同步时自动替换旧源', async () => {
        syncPluginSearchProviders([
            {
                id: 'plugin:community_kuaifan_wiki:docs',
                app_id: 'community_kuaifan_wiki',
                key: 'docs',
                name: '团队知识库',
                icon: 'appstore/api/v1/asset/community_kuaifan_wiki/logo.svg',
                menu_key: 'home',
                order: 100,
                in_app_search: false,
            },
        ])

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
})
