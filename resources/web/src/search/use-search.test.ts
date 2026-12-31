import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {nextTick, ref} from 'vue'
import {formatActivity, registerSearchProvider, searchSources, type CoreSearchType, type PluginSearchType, type SearchItem, type SearchProvider, type SearchType} from './sources'
import {PLUGIN_SEARCH_CONCURRENCY, REVEAL_WINDOW_MS, useSearch} from './use-search'
import {dayjs} from '@/utils/dayjs'

function fakeItems(type: SearchType, key: string, count: number): SearchItem[] {
    return Array.from({length: count}, (_, index) => ({
        key, type, uid: String(index), id: index, title: `${type}${index}`, desc: '', activity: '',
        icon: type === 'app' ? {kind: 'app', icon: ''} : {kind: 'task'},
        tags: [],
        raw: type === 'app' ? {kind: 'micro', micro: {id: `app-${index}`, key: 'home'}} : {},
    }) as unknown as SearchItem)
}

const flush = async () => {
    await vi.advanceTimersByTimeAsync(0)
    await nextTick()
}

describe('useSearch', () => {
    const calls: [SearchType, string, number][] = []
    const counts: Record<CoreSearchType, number> = {app: 0, task: 12, project: 0, message: 2, contact: 0, file: 0}

    beforeEach(() => {
        vi.useFakeTimers()
        calls.length = 0
        Object.assign(counts, {app: 0, task: 12, project: 0, message: 2, contact: 0, file: 0})
        for (const type of Object.keys(counts) as CoreSearchType[]) {
            if (type === 'app') {
                vi.spyOn(searchSources, type).mockImplementation((key, take) => {
                    calls.push([type, key, take])
                    return fakeItems(type, key, Math.min(counts[type], take))
                })
            } else {
                vi.spyOn(searchSources, type).mockImplementation(async (key, take) => {
                    calls.push([type, key, take])
                    return fakeItems(type, key, Math.min(counts[type], take))
                })
            }
        }
    })

    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('本地应用源 0ms 瞬时出结果，五类远程源防抖 500ms 后一起搜', async () => {
        counts.app = 3
        const search = useSearch(ref(10), ref(false))
        search.keyword.value = 'a'
        await nextTick()
        search.keyword.value = 'ab'
        await nextTick()

        // 0ms 时应用结果已经出现，远程源尚未触发
        expect(search.groups.value.map(group => [group.type, group.items.length, group.more])).toEqual([['app', 3, false]])
        expect(search.searching.value).toBe(true)

        await vi.advanceTimersByTimeAsync(499)
        expect(calls.filter(([type]) => type !== 'app')).toHaveLength(0)

        await vi.advanceTimersByTimeAsync(1)
        await flush()
        expect(calls.filter(([type]) => type !== 'app').map(([type, key, take]) => `${type}:${key}:${take}`)).toEqual([
            'task:ab:10', 'project:ab:10', 'message:ab:10', 'contact:ab:10', 'file:ab:10',
        ])
        expect(search.tagTypes.value).toEqual(['app', 'task', 'message'])
        expect(search.groups.value.map(group => [group.type, group.items.length, group.more])).toEqual([
            ['app', 3, false],
            ['task', 10, true],
            ['message', 2, false],
        ])
    })

    it('应用源在全部下最多 5 条（移动端跟 groupLimit 取较小值），超出才显示查看全部', async () => {
        counts.app = 6
        const search = useSearch(ref(10), ref(false))
        search.keyword.value = 'app'
        await nextTick()
        expect(search.groups.value[0]).toMatchObject({type: 'app', more: true})
        expect(search.groups.value[0]?.items).toHaveLength(5)

        // 切到应用标签后展示全量且不重复触发远程请求
        search.action.value = 'app'
        await nextTick()
        expect(search.groups.value[0]?.items).toHaveLength(6)
        expect(search.groups.value[0]?.more).toBe(false)

        // 刚好 5 条时不误报「查看全部」
        counts.app = 5
        search.action.value = ''
        search.keyword.value = 'five'
        await nextTick()
        expect(search.groups.value[0]).toMatchObject({type: 'app', more: false})
        expect(search.groups.value[0]?.items).toHaveLength(5)
    })

    it('全部下按限制截断；选中远程类型补搜 50 条且不截断', async () => {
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

    it('支持动态注册插件内容搜索源并随取消注册移除', async () => {
        const unregister = registerSearchProvider({
            type: 'plugin:crm',
            name: '客户关系管理',
            translated: true,
            mode: 'async',
            paginated: true,
            search: async (key, take) => {
                calls.push(['plugin:crm', key, take])
                return [{
                    key,
                    type: 'plugin:crm',
                    uid: 'cust-1',
                    id: 1,
                    title: '星辰科技',
                    desc: '客户 · 跟进中',
                    activity: '',
                    icon: {kind: 'app', icon: 'apps/crm/logo.svg'},
                    tags: [],
                    raw: {appId: 'crm', key: 'home', query: {customer_id: 1}},
                }]
            },
        })
        try {
            const search = useSearch(ref(10), ref(false))
            search.keyword.value = '星辰'
            await vi.advanceTimersByTimeAsync(500)
            await flush()

            expect(search.tagTypes.value).toContain('plugin:crm')
            expect(search.tagTabs.value.find(tab => tab.type === 'plugin:crm')).toEqual({
                type: 'plugin:crm',
                name: '客户关系管理',
                translated: true,
            })
            expect(search.groups.value.find(group => group.type === 'plugin:crm')?.items[0]?.title).toBe('星辰科技')
        } finally {
            unregister()
        }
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

    it('揭示窗口内低优先级先返回时先暂扣，待高优先级落位后按优先级顺次展示', async () => {
        const delayed = (type: CoreSearchType, delay: number, count: number) =>
            vi.spyOn(searchSources, type).mockImplementation(key => new Promise(resolve => {
                setTimeout(() => resolve(fakeItems(type, key, count)), delay)
            }))

        delayed('task', 300, 2)
        delayed('project', 50, 0)
        delayed('message', 100, 2)
        delayed('contact', 50, 0)
        delayed('file', 50, 0)

        const search = useSearch(ref(10), ref(false))
        search.keyword.value = 'order'
        await vi.advanceTimersByTimeAsync(500)

        // 100ms 时 message 已返回，但 task 仍在加载且 1000ms 揭示窗口未关闭 → message 暂扣不跳出来
        await vi.advanceTimersByTimeAsync(100)
        await flush()
        expect(search.groups.value).toEqual([])

        // 300ms 时 task 返回 → task 与被暂扣的 message 按优先级顺次展示
        await vi.advanceTimersByTimeAsync(200)
        await flush()
        expect(search.groups.value.map(group => group.type)).toEqual(['task', 'message'])
    })

    it('高优先级超时超过揭示窗口时，窗口关闭先释放低优先级，晚到的高优先级只追加到末尾不插队', async () => {
        counts.app = 1
        const delayed = (type: CoreSearchType, delay: number, count: number) =>
            vi.spyOn(searchSources, type).mockImplementation(key => new Promise(resolve => {
                setTimeout(() => resolve(fakeItems(type, key, count)), delay)
            }))

        delayed('task', REVEAL_WINDOW_MS + 500, 2)
        delayed('project', 50, 0)
        delayed('message', 150, 2)
        delayed('contact', 50, 0)
        delayed('file', 50, 0)

        const search = useSearch(ref(10), ref(false))
        search.keyword.value = 'slow'
        await nextTick()
        // 0ms 时应用源直接展示，不等待远程源
        expect(search.groups.value.map(group => group.type)).toEqual(['app'])

        // 触发 500ms 防抖
        await vi.advanceTimersByTimeAsync(500)
        // 150ms 后 message 返回但被暂扣（只看到 app）
        await vi.advanceTimersByTimeAsync(150)
        await flush()
        expect(search.groups.value.map(group => group.type)).toEqual(['app'])

        // 到达 1000ms 揭示窗口上限 → 立刻释放 message
        await vi.advanceTimersByTimeAsync(REVEAL_WINDOW_MS - 150)
        await flush()
        expect(search.groups.value.map(group => group.type)).toEqual(['app', 'message'])

        // 1500ms 时慢速 task 返回 → 只追加到末尾，不插队到 message 前面
        await vi.advanceTimersByTimeAsync(500)
        await flush()
        expect(search.groups.value.map(group => group.type)).toEqual(['app', 'message', 'task'])
        // 类型筛选栏仍按固定优先级排序
        expect(search.tagTypes.value).toEqual(['app', 'task', 'message'])
    })

    it('高优先级源报错失败时立即释放被暂扣的低优先级源', async () => {
        vi.spyOn(searchSources, 'task').mockImplementation(() => new Promise((_, reject) => {
            setTimeout(() => reject(new Error('timeout')), 200)
        }))
        vi.spyOn(searchSources, 'message').mockImplementation(key => new Promise(resolve => {
            setTimeout(() => resolve(fakeItems('message', key, 2)), 80)
        }))

        const search = useSearch(ref(10), ref(false))
        search.keyword.value = 'err'
        await vi.advanceTimersByTimeAsync(500)

        await vi.advanceTimersByTimeAsync(80)
        await flush()
        expect(search.groups.value).toEqual([])

        // 200ms 时 task 失败 → message 立即释放，无需干等到 1000ms
        await vi.advanceTimersByTimeAsync(120)
        await flush()
        expect(search.groups.value.map(group => group.type)).toEqual(['message'])
    })

    it('退格回到曾搜过的关键词时不泄漏旧结果缓存', async () => {
        const search = useSearch(ref(10), ref(false))
        search.keyword.value = 'a'
        await vi.advanceTimersByTimeAsync(500)
        await flush()
        expect(search.items.value.length).toBeGreaterThan(0)

        search.keyword.value = 'ab'
        await nextTick()
        search.keyword.value = 'a'
        await nextTick()
        // 新的远程防抖尚未触发，不应残留上次 'a' 的旧任务结果
        expect(search.items.value).toHaveLength(0)
        expect(search.groups.value).toEqual([])
    })

    describe('按需插件搜索、当前应用自动带入与单应用钻入', () => {
        function registerOnDemand(appId: string, name: string, impl: SearchProvider['search']): () => void {
            return registerSearchProvider({
                type: `plugin:${appId}:default`,
                name,
                translated: true,
                mode: 'async',
                paginated: true,
                appId,
                icon: `https://host/apps/${appId}/logo.svg`,
                onDemand: true,
                search: impl,
            })
        }

        function pluginResult(appId: string, key: string, count: number): SearchItem[] {
            const type: PluginSearchType = `plugin:${appId}:default`
            return Array.from({length: count}, (_, index) => ({
                key,
                type,
                uid: `${appId}-${index}`,
                id: 0,
                title: `${appId}-item-${index}`,
                desc: '',
                activity: '',
                icon: {kind: 'app', icon: ''},
                tags: [],
                raw: {appId, key: 'home'},
            }))
        }

        it('onDemand 插件源默认不随全局搜索自动发请求，点击单胶囊原地发 1 个请求并追加结果', async () => {
            const unregs = [
                registerOnDemand('wiki', '知识库', async (key, take) => {
                    calls.push(['plugin:wiki:default', key, take])
                    return pluginResult('wiki', key, 2)
                }),
                registerOnDemand('bookmarks', '团队书签', async (key, take) => {
                    calls.push(['plugin:bookmarks:default', key, take])
                    return []
                }),
            ]
            try {
                const search = useSearch(ref(10), ref(false))
                search.keyword.value = 'GPU'
                await vi.advanceTimersByTimeAsync(500)
                await flush()

                // 全局默认搜索不触发任何 onDemand 插件源
                expect(calls.filter(([type]) => type.startsWith('plugin:'))).toHaveLength(0)
                expect(search.onDemandPills.value.map(p => [p.provider.appId, p.status])).toEqual([
                    ['wiki', 'idle'],
                    ['bookmarks', 'idle'],
                ])

                // 点击知识库胶囊：仅发 1 个请求，原地追加结果并记录命中条数
                search.searchOnDemand('plugin:wiki:default')
                await flush()
                expect(calls.filter(([type]) => type.startsWith('plugin:'))).toEqual([['plugin:wiki:default', 'GPU', 10]])
                expect(search.onDemandPills.value[0]).toMatchObject({status: 'loaded', count: 2})
                expect(search.groups.value.at(-1)).toMatchObject({type: 'plugin:wiki:default', name: '知识库', contextApp: false})

                // 再次点击已命中的胶囊 → 切到该类型标签
                search.searchOnDemand('plugin:wiki:default')
                await flush()
                expect(search.action.value).toBe('plugin:wiki:default')

                // 点击无结果的书签胶囊 → 标记 count = 0 且不重复发请求
                search.action.value = ''
                search.searchOnDemand('plugin:bookmarks:default')
                await flush()
                expect(search.onDemandPills.value[1]).toMatchObject({status: 'loaded', count: 0})
                const prevLen = calls.length
                search.searchOnDemand('plugin:bookmarks:default')
                await flush()
                expect(calls.length).toBe(prevLen)
            } finally {
                unregs.forEach(fn => fn())
            }
        })

        it('当前处于某支持搜索的应用内：空窗打开自动带入并前置，有保留历史时不打扰直至清空', async () => {
            let currentApp = 'procurement'
            const unregs = [
                registerOnDemand('procurement', '采购管理', async (key, take) => {
                    calls.push(['plugin:procurement:default', key, take])
                    return pluginResult('procurement', key, 1)
                }),
                registerOnDemand('wiki', '知识库', async (key, take) => {
                    calls.push(['plugin:wiki:default', key, take])
                    return pluginResult('wiki', key, 1)
                }),
            ]
            try {
                const search = useSearch(ref(10), ref(false), undefined, {
                    getCurrentAppId: () => currentApp,
                })
                search.syncContextApp(currentApp)
                expect(search.contextAppMeta.value?.appId).toBe('procurement')

                // 空窗开始新搜索 → 自动带入 procurement，不带入 wiki
                search.keyword.value = '合同'
                await vi.advanceTimersByTimeAsync(500)
                await flush()

                expect(calls.filter(([type]) => type.startsWith('plugin:')).map(([t]) => t)).toEqual(['plugin:procurement:default'])
                expect(search.groups.value[0]).toMatchObject({type: 'plugin:procurement:default', contextApp: true})
                expect(search.onDemandPills.value.map(p => p.provider.appId)).toEqual(['wiki'])

                // 有保留关键词时切到 wiki 应用并重新打开弹窗 → 不覆盖 contextApp，也不重搜
                currentApp = 'wiki'
                const callCountBefore = calls.length
                search.syncContextApp('wiki')
                await flush()
                expect(search.contextAppMeta.value?.appId).toBe('procurement')
                expect(calls.length).toBe(callCountBefore)

                // 清空后重新搜索 → 自动切到新的当前应用 wiki
                search.keyword.value = ''
                await nextTick()
                expect(search.contextAppMeta.value?.appId).toBe('wiki')
                search.keyword.value = '运维'
                await vi.advanceTimersByTimeAsync(500)
                await flush()
                expect(calls.slice(callCountBefore).filter(([t]) => t.startsWith('plugin:')).map(([t]) => t)).toEqual(['plugin:wiki:default'])
            } finally {
                unregs.forEach(fn => fn())
            }
        })

        it('单应用钻入仅查该应用（0 核心请求且无需等防抖），退出后恢复全局搜索', async () => {
            const unreg = registerOnDemand('contracts', '合同管理', async (key, take) => {
                calls.push(['plugin:contracts:default', key, take])
                return pluginResult('contracts', key, 2)
            })
            try {
                const search = useSearch(ref(10), ref(false))
                search.keyword.value = '合同'
                await vi.advanceTimersByTimeAsync(500)
                await flush()
                calls.length = 0

                search.drillIntoApp('contracts')
                await flush()
                // 0ms 立即只查 contracts，不查 task/message/app 等核心源
                expect(calls).toEqual([['plugin:contracts:default', '合同', 50]])
                expect(search.drillAppMeta.value?.appId).toBe('contracts')
                expect(search.onDemandPills.value).toEqual([])
                expect(search.groups.value.map(g => g.type)).toEqual(['plugin:contracts:default'])

                // 退出单应用钻入 → 立即恢复全局核心搜索，不自动搜 contracts
                calls.length = 0
                search.exitDrillApp()
                await flush()
                expect(search.drillAppMeta.value).toBeNull()
                expect(calls.some(([t]) => t === 'task')).toBe(true)
                expect(calls.some(([t]) => t === 'plugin:contracts:default')).toBe(false)
            } finally {
                unreg()
            }
        })

        it('底部胶囊按最近打开应用频次排序，且搜索全部应用严格受并发上限控制', async () => {
            let activeCount = 0
            let maxActive = 0
            const appIds = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']
            const unregs = appIds.map(id => registerOnDemand(id, `App ${id}`, key => new Promise(resolve => {
                activeCount++
                maxActive = Math.max(maxActive, activeCount)
                setTimeout(() => {
                    activeCount--
                    resolve(pluginResult(id, key, id === 'a5' ? 1 : 0))
                }, 50)
            })))
            try {
                const search = useSearch(ref(10), ref(false), undefined, {
                    getRecentAppNames: () => ['a5:home', 'a2:home'],
                })
                expect(search.onDemandPills.value.map(p => p.provider.appId)).toEqual(['a5', 'a2', 'a1', 'a3', 'a4', 'a6'])

                search.keyword.value = 'test'
                await vi.advanceTimersByTimeAsync(500)
                await flush()

                search.searchAllOnDemand()
                expect(search.batchProgress.value).toEqual({active: true, done: 0, total: 6})

                await vi.advanceTimersByTimeAsync(150)
                await flush()
                expect(maxActive).toBeLessThanOrEqual(PLUGIN_SEARCH_CONCURRENCY)
                expect(search.batchProgress.value).toEqual({active: false, done: 6, total: 6})
                expect(search.groups.value.some(g => g.type === 'plugin:a5:default')).toBe(true)
            } finally {
                unregs.forEach(fn => fn())
            }
        })

        it('单点后面的应用胶囊会记为最近搜索，当次不原地跳动，下次新搜索自动置前（批量搜全部不冲乱顺序）', async () => {
            let recentSearched: string[] = []
            const appIds = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6']
            const unregs = appIds.map(id => registerOnDemand(id, `App ${id}`, async key => pluginResult(id, key, 1)))
            try {
                const search = useSearch(ref(10), ref(false), undefined, {
                    getRecentAppNames: () => ['a2:home'],
                    getRecentSearchAppIds: () => recentSearched,
                    recordRecentSearchApp: id => {
                        recentSearched = [id, ...recentSearched.filter(item => item !== id)]
                    },
                })
                expect(search.onDemandPills.value.map(p => p.provider.appId)).toEqual(['a2', 'a1', 'a3', 'a4', 'a5', 'a6'])

                search.keyword.value = 'k1'
                await vi.advanceTimersByTimeAsync(500)
                await flush()

                // 点击排在最后的 a6 → 已记录，但本轮顺序锁定不原地跳动
                search.searchOnDemand('plugin:a6:default')
                await flush()
                expect(recentSearched).toEqual(['a6'])
                expect(search.onDemandPills.value.map(p => p.provider.appId)).toEqual(['a2', 'a1', 'a3', 'a4', 'a5', 'a6'])

                // 点击「搜索全部应用」不记录到最近搜索，避免把常用前 5 个冲乱
                search.searchAllOnDemand()
                await flush()
                expect(recentSearched).toEqual(['a6'])

                // 下一次新搜索 → a6 自动排到第 1 位（优先于最近打开的 a2）
                search.keyword.value = 'k2'
                await nextTick()
                expect(search.onDemandPills.value.map(p => p.provider.appId)).toEqual(['a6', 'a2', 'a1', 'a3', 'a4', 'a5'])
            } finally {
                unregs.forEach(fn => fn())
            }
        })

        it('冷启动插件源未返回前：先用应用元信息兜底防闪烁，抢输关键词待源就绪后自动补查当前应用且不重复查询', async () => {
            const providersLoaded = ref(false)
            const search = useSearch(ref(10), ref(false), undefined, {
                getCurrentAppId: () => 'wiki',
                providersLoaded,
                resolveAppMeta: id => id === 'wiki' ? {name: '团队知识库', icon: 'wiki.svg'} : null,
            })
            search.syncContextApp('wiki')

            // 插件源尚未返回时，contextAppMeta 先由 microApp 元信息兜底，占位提示不闪烁
            expect(search.contextAppMeta.value).toEqual({appId: 'wiki', name: '团队知识库', icon: 'wiki.svg'})

            // 用户在 providers 返回前直接输入关键词并完成首轮核心搜索
            search.keyword.value = 'SOP'
            await vi.advanceTimersByTimeAsync(500)
            await flush()
            expect(calls.filter(([type]) => type.startsWith('plugin:'))).toHaveLength(0)

            // 700ms 时插件搜索源返回并注册 → 自动补查当前应用 wiki
            const unreg = registerOnDemand('wiki', '知识库', async (key, take) => {
                calls.push(['plugin:wiki:default', key, take])
                return pluginResult('wiki', key, 2)
            })
            try {
                providersLoaded.value = true
                await flush()

                expect(search.contextAppMeta.value).toEqual({
                    appId: 'wiki',
                    name: '知识库',
                    icon: 'https://host/apps/wiki/logo.svg',
                })
                expect(calls.filter(([type]) => type.startsWith('plugin:'))).toEqual([['plugin:wiki:default', 'SOP', 10]])
                expect(search.groups.value.find(g => g.type === 'plugin:wiki:default')).toMatchObject({
                    type: 'plugin:wiki:default',
                    contextApp: true,
                })
                expect(search.tagTypes.value).toContain('plugin:wiki:default')

                // 再次同步同名源不触发重复请求
                unreg()
                const unreg2 = registerOnDemand('wiki', '知识库', async (key, take) => {
                    calls.push(['plugin:wiki:default', key, take])
                    return pluginResult('wiki', key, 2)
                })
                try {
                    await flush()
                    expect(calls.filter(([type]) => type.startsWith('plugin:'))).toHaveLength(1)
                } finally {
                    unreg2()
                }
            } finally {
                unreg()
            }

            // 加载完毕但目标应用并不支持搜索时，兜底元信息清除
            const providersLoaded2 = ref(false)
            const search2 = useSearch(ref(10), ref(false), undefined, {
                providersLoaded: providersLoaded2,
                resolveAppMeta: id => id === 'plain' ? {name: '普通应用', icon: ''} : null,
            })
            search2.syncContextApp('plain')
            expect(search2.contextAppMeta.value).toEqual({appId: 'plain', name: '普通应用', icon: ''})
            providersLoaded2.value = true
            expect(search2.contextAppMeta.value).toBeNull()
        })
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
