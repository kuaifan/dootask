/**
 * 全局搜索的状态：基于 Provider 注册表 + 有序防跳动揭示状态机（借鉴 Nextcloud Unified Search v36）
 * - instant 源（如已安装应用）：关键词变化时 0ms 立即出结果并进入 revealOrder，无需等待防抖
 * - async 核心源（任务 / 项目 / 消息 / 联系人 / 文件）：防抖 500ms 后并发请求
 * - 插件内容源（onDemand = true）：默认不随全局搜索自动扇出，避免安装数十款应用后拖慢搜索；仅在三种场景下触发：
 *   1. 当前正处于某支持搜索的应用内，且搜索窗无保留内容时，自动将当前应用纳入本次搜索并前置展示；
 *   2. 点击「应用」结果行的「搜应用内」，钻入该应用定向单搜；
 *   3. 点击结果底部按最近使用频次排序的应用胶囊（单点仅发 1 个请求，原地追加结果），或点「搜索全部应用」按 4 并发池分批展开
 * - 防跳动揭示窗口（REVEAL_WINDOW_MS = 1000ms）：
 *   - 窗口内低优先级源若先返回，先标记为 blocked 等待高优先级源，待前置源落位后按优先级顺次揭示；
 *   - 超过 1 秒窗口关闭，立即释放所有 blocked 结果；窗口关闭后晚到的源哪怕优先级更高，也只追加到 revealOrder 末尾，绝不前插把正在浏览/点击的列表顶跑
 * - 类型栏只列出有结果的类型；远程搜索中保持不动，结果确定后再更新，避免闪烁
 * - hideAiBot 时去掉消息结果里的 AI 机器人单聊（App 隐藏 AI 时）
 */
import {computed, getCurrentScope, onScopeDispose, reactive, ref, watch, type Ref} from 'vue'
import {isAiBotUser} from '@/user/bot'
import {searchProviders, type SearchItem, type SearchProvider, type SearchType} from './sources'

const DEBOUNCE = 500
const TAKE_ALL = 10
const TAKE_TYPE = 50
export const REVEAL_WINDOW_MS = 1000
/** 按需批量展开插件搜索源时的最大并发请求数，防止安装大量插件时触发限流 */
export const PLUGIN_SEARCH_CONCURRENCY = 4
/** 底部按需搜索胶囊默认折叠展示上限 */
export const ON_DEMAND_TOP_LIMIT = 5

type ProviderStatus = 'idle' | 'loading' | 'blocked' | 'loaded' | 'failed'
export type OnDemandStatus = 'idle' | 'loading' | 'loaded' | 'failed'

export interface SearchGroup {
    type: SearchType
    name: string
    translated: boolean
    items: SearchItem[]
    /** 被截断，或已到单次请求上限（可能还有更多） */
    more: boolean
    /** 是否因当前正位于该应用内而自动纳入 */
    contextApp?: boolean
}

export interface SearchTagTab {
    type: SearchType | ''
    name: string
    translated: boolean
}

export interface OnDemandPill {
    provider: SearchProvider
    status: OnDemandStatus
    count: number
}

export interface BatchSearchProgress {
    active: boolean
    done: number
    total: number
}

export interface UseSearchOptions {
    /** 解析当前正在使用的微应用 ID（空搜索窗开始新搜索时自动带入） */
    getCurrentAppId?: () => string
    /** 最近打开的应用入口名列表（`appid:key`），用于按最近常用度排序底部胶囊 */
    getRecentAppNames?: () => string[]
    /** 最近在全局搜索里主动点选过的应用 ID 列表（新的在前，优先级高于最近打开的应用） */
    getRecentSearchAppIds?: () => string[]
    /** 记录用户主动点选的搜索应用（单点胶囊或「搜应用内」时调用，批量搜全部不调用） */
    recordRecentSearchApp?: (appId: string) => void
    /** 插件搜索源是否已完成首轮服务端拉取（未完成时允许先用应用元信息占位，避免冷启动闪烁） */
    providersLoaded?: Ref<boolean>
    /** 根据应用 ID 解析已安装应用的名称与图标（作为插件源未返回前的兜底展示） */
    resolveAppMeta?: (appId: string) => {name: string, icon: string} | null
}

function isAiBotMessage(item: SearchItem): boolean {
    return item.type === 'message' && item.raw.type === 'user' && isAiBotUser(item.raw)
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
    return !!value && typeof (value as PromiseLike<T>).then === 'function'
}

function appIdFromMenuName(name: string): string {
    const colon = name.indexOf(':')
    return colon > 0 ? name.slice(0, colon) : name
}

/** @param groupLimit 「全部」下每类显示几条 */
export function useSearch(
    groupLimit: Ref<number>,
    hideAiBot: Ref<boolean>,
    providers: Ref<readonly SearchProvider[]> = searchProviders,
    options?: UseSearchOptions,
) {
    const keyword = ref('')
    const action = ref<SearchType | ''>('')
    const contextAppId = ref('')
    const drillAppId = ref('')
    const results = reactive<SearchItem[]>([])
    const statuses = reactive<Record<string, ProviderStatus>>({})
    const onDemandChecked = reactive<Record<string, {status: Exclude<OnDemandStatus, 'idle'>, count: number}>>({})
    const batchProgress = ref<BatchSearchProgress>({active: false, done: 0, total: 0})
    const revealOrder = ref<SearchType[]>([])
    const pending = ref(false)
    const loading = ref(0)
    const tagTypes = ref<SearchType[]>([])
    /** 本轮搜索锁定后的常用应用优先级快照（避免当次点击胶囊时原地跳动，下一次新搜索时生效） */
    const recentOrderSnapshot = ref<string[]>([])

    function snapshotRecentOrder(): string[] {
        const ordered: string[] = []
        const seen = new Set<string>()
        const push = (id: string) => {
            const clean = id.trim()
            if (clean && !seen.has(clean)) {
                seen.add(clean)
                ordered.push(clean)
            }
        }
        options?.getRecentSearchAppIds?.().forEach(push)
        options?.getRecentAppNames?.().forEach(name => push(appIdFromMenuName(name)))
        return ordered
    }
    recentOrderSnapshot.value = snapshotRecentOrder()

    let timer: ReturnType<typeof setTimeout> | undefined
    let revealTimer: ReturnType<typeof setTimeout> | undefined
    let revealWindowOpen = false
    let abortController: AbortController | undefined
    let generation = 0
    let searchedKeyword = ''

    const searchableAppIds = computed<Set<string>>(() => {
        const set = new Set<string>()
        for (const provider of providers.value) {
            if (provider.onDemand && provider.appId) {
                set.add(provider.appId)
            }
        }
        return set
    })

    /** 当前会话生效的上下文应用（仅当该应用声明了按需搜索且未钻入其他单应用时有效） */
    const activeContextAppId = computed(() => {
        if (drillAppId.value || !contextAppId.value) {
            return ''
        }
        return searchableAppIds.value.has(contextAppId.value) ? contextAppId.value : ''
    })

    const activeContextProviders = computed<readonly SearchProvider[]>(() => {
        const appId = activeContextAppId.value
        return appId ? providers.value.filter(provider => provider.onDemand && provider.appId === appId) : []
    })

    const drilledProviders = computed<readonly SearchProvider[]>(() => {
        const appId = drillAppId.value
        return appId ? providers.value.filter(provider => provider.onDemand && provider.appId === appId) : []
    })

    /** 当前被钻入应用的元信息（名称、图标） */
    const drillAppMeta = computed<{appId: string, name: string, icon: string} | null>(() => {
        const first = drilledProviders.value[0]
        if (!first || !drillAppId.value) {
            return null
        }
        return {appId: drillAppId.value, name: first.name, icon: first.icon ?? ''}
    })

    /** 当前上下文应用的元信息（用于空态占位提示；冷启动插件源未就绪前先回退到已安装应用元信息防闪烁） */
    const contextAppMeta = computed<{appId: string, name: string, icon: string} | null>(() => {
        const first = activeContextProviders.value[0]
        if (first && activeContextAppId.value) {
            return {appId: activeContextAppId.value, name: first.name, icon: first.icon ?? ''}
        }
        if (!drillAppId.value && contextAppId.value && options?.providersLoaded && !options.providersLoaded.value) {
            const fallback = options.resolveAppMeta?.(contextAppId.value)
            if (fallback) {
                return {appId: contextAppId.value, name: fallback.name, icon: fallback.icon}
            }
        }
        return null
    })

    /** 本轮未自动触发、可在底部按需点选的插件搜索源（按本轮快照的「最近搜过 > 最近打开 > 默认顺序」排序） */
    const remainingOnDemandProviders = computed<readonly SearchProvider[]>(() => {
        if (drillAppId.value) {
            return []
        }
        const ctxId = activeContextAppId.value
        const list = providers.value.filter(provider => provider.onDemand && provider.appId !== ctxId)
        if (list.length <= 1 || recentOrderSnapshot.value.length === 0) {
            return list
        }
        const recentRank = new Map<string, number>()
        recentOrderSnapshot.value.forEach((id, index) => {
            if (!recentRank.has(id)) {
                recentRank.set(id, index)
            }
        })
        return list
            .map((provider, index) => ({
                provider,
                index,
                rank: provider.appId && recentRank.has(provider.appId) ? recentRank.get(provider.appId)! : Number.MAX_SAFE_INTEGER,
            }))
            .sort((a, b) => (a.rank - b.rank) || (a.index - b.index))
            .map(entry => entry.provider)
    })

    const onDemandPills = computed<OnDemandPill[]>(() => remainingOnDemandProviders.value.map(provider => {
        const state = onDemandChecked[provider.type]
        return {
            provider,
            status: state?.status ?? 'idle',
            count: state?.count ?? 0,
        }
    }))

    /** 全部支持搜索的插件源总数（含当前应用） */
    const totalOnDemandCount = computed(() => providers.value.filter(provider => provider.onDemand).length)

    const searching = computed(() => pending.value || loading.value > 0)
    const keyItems = computed(() => results.filter(item => item.key === keyword.value && !(hideAiBot.value && isAiBotMessage(item))))
    const items = computed(() => action.value ? keyItems.value.filter(item => item.type === action.value) : keyItems.value)

    /** 结果类型栏排序：应用 → 当前上下文应用 → 其余核心源 → 按需点开的插件源 */
    const orderedProviderTypes = computed<SearchType[]>(() => {
        const instantCore = providers.value.filter(p => !p.onDemand && p.mode === 'instant').map(p => p.type)
        const ctxTypes = activeContextProviders.value.map(p => p.type)
        const asyncCore = providers.value.filter(p => !p.onDemand && p.mode === 'async').map(p => p.type)
        const otherOnDemand = providers.value.filter(p => p.onDemand && !ctxTypes.includes(p.type)).map(p => p.type)
        return [...instantCore, ...ctxTypes, ...asyncCore, ...otherOnDemand]
    })

    const resultTypes = computed<SearchType[]>(() => orderedProviderTypes.value
        .filter(type => keyItems.value.some(item => item.type === type)))

    const tagTabs = computed<SearchTagTab[]>(() => {
        const byType = new Map(providers.value.map(provider => [provider.type, provider]))
        return [
            {type: '', name: '全部', translated: false},
            ...tagTypes.value.flatMap(type => {
                const provider = byType.get(type)
                return provider ? [{type: provider.type, name: provider.name, translated: provider.translated ?? false}] : []
            }),
        ]
    })

    const groups = computed<SearchGroup[]>(() => {
        const byType = new Map(providers.value.map(provider => [provider.type, provider]))
        const ctxId = activeContextAppId.value
        const orderedTypes: readonly SearchType[] = action.value ? [action.value] : revealOrder.value
        return orderedTypes.flatMap(type => {
            const provider = byType.get(type)
            if (!provider) {
                return []
            }
            const list = items.value.filter(item => item.type === type)
            if (list.length === 0) {
                return []
            }
            const limit = (action.value || drillAppId.value)
                ? Infinity
                : (provider.allLimit !== undefined ? Math.min(groupLimit.value, provider.allLimit) : groupLimit.value)
            const more = !action.value && !drillAppId.value && (list.length > limit || (provider.paginated !== false && list.length >= TAKE_ALL))
            return [{
                type: provider.type,
                name: provider.name,
                translated: provider.translated ?? false,
                items: list.slice(0, limit),
                more,
                contextApp: !!ctxId && provider.onDemand === true && provider.appId === ctxId,
            }]
        })
    })

    function autoInstantProviders(): SearchProvider[] {
        if (drillAppId.value) {
            return []
        }
        return providers.value.filter(provider => provider.mode === 'instant' && !provider.onDemand)
    }

    function autoAsyncProviders(): SearchProvider[] {
        if (drillAppId.value) {
            return [...drilledProviders.value]
        }
        return [
            ...activeContextProviders.value,
            ...providers.value.filter(provider => provider.mode === 'async' && !provider.onDemand),
        ]
    }

    function stopRevealTimer() {
        revealWindowOpen = false
        clearTimeout(revealTimer)
        revealTimer = undefined
    }

    function clearMap(map: Record<string, unknown>) {
        Object.keys(map).forEach(key => {
            delete map[key]
        })
    }

    function hasVisibleItems(type: SearchType): boolean {
        return keyItems.value.some(item => item.type === type)
    }

    /** 只追加不前插：新落位的分组追加到 revealOrder 末尾，绝不把已在屏幕上的分组顶跑 */
    function appendToRevealOrder(type: SearchType) {
        if (hasVisibleItems(type) && !revealOrder.value.includes(type)) {
            revealOrder.value = [...revealOrder.value, type]
        }
    }

    /** 首屏揭示窗口内，若同批更高优先级的 async 源仍在 loading / blocked，则暂扣本源 */
    function shouldBlockAsync(type: SearchType, batchTypes: readonly SearchType[]): boolean {
        if (!revealWindowOpen) {
            return false
        }
        const index = batchTypes.indexOf(type)
        if (index <= 0) {
            return false
        }
        return batchTypes.slice(0, index).some(prev => statuses[prev] === 'loading' || statuses[prev] === 'blocked')
    }

    /** 只升不降：前置高优先级源全部落位（loaded / failed）后，按优先级顺次释放 blocked 源 */
    function reconcileBlocked(batchTypes: readonly SearchType[]) {
        for (const type of batchTypes) {
            if (statuses[type] !== 'blocked') {
                continue
            }
            if (!shouldBlockAsync(type, batchTypes)) {
                statuses[type] = 'loaded'
                appendToRevealOrder(type)
            }
        }
    }

    /** 揭示窗口关闭（超时或全员完成）：释放所有被暂扣的分组 */
    function unblockAll(batchTypes: readonly SearchType[]) {
        stopRevealTimer()
        for (const type of batchTypes) {
            if (statuses[type] === 'blocked') {
                statuses[type] = 'loaded'
                appendToRevealOrder(type)
            }
        }
    }

    function startRevealWindow(batchTypes: readonly SearchType[]) {
        stopRevealTimer()
        revealWindowOpen = true
        revealTimer = setTimeout(() => unblockAll(batchTypes), REVEAL_WINDOW_MS)
    }

    function merge(list: SearchItem[]) {
        for (const item of list) {
            const index = results.findIndex(result => result.type === item.type && result.uid === item.uid)
            if (index > -1) {
                results.splice(index, 1, item)
            } else {
                results.push(item)
            }
        }
    }

    function runProvider(
        provider: SearchProvider,
        key: string,
        currentGen: number,
        batchTypes: readonly SearchType[],
        signal?: AbortSignal,
        keepVisible = false,
    ) {
        const take = action.value === provider.type || drillAppId.value || provider.paginated === false ? TAKE_TYPE : TAKE_ALL
        let output: SearchItem[] | Promise<SearchItem[]>
        try {
            output = provider.search(key, take, signal)
        } catch {
            if (currentGen === generation) {
                statuses[provider.type] = 'failed'
                reconcileBlocked(batchTypes)
            }
            return
        }
        if (!isPromiseLike(output)) {
            if (currentGen === generation && !signal?.aborted) {
                merge(output)
                statuses[provider.type] = 'loaded'
                appendToRevealOrder(provider.type)
            }
            return
        }
        loading.value++
        output
            .then(list => {
                if (currentGen !== generation || signal?.aborted) {
                    return
                }
                merge(list)
                if (keepVisible || action.value === provider.type || provider.mode === 'instant') {
                    statuses[provider.type] = 'loaded'
                    appendToRevealOrder(provider.type)
                } else {
                    const blocked = shouldBlockAsync(provider.type, batchTypes)
                    statuses[provider.type] = blocked ? 'blocked' : 'loaded'
                    if (!blocked) {
                        appendToRevealOrder(provider.type)
                    }
                }
                reconcileBlocked(batchTypes)
            })
            .catch(() => {
                if (currentGen !== generation || signal?.aborted) {
                    return
                }
                if (!keepVisible) {
                    statuses[provider.type] = 'failed'
                }
                reconcileBlocked(batchTypes)
            })
            .finally(() => {
                loading.value--
                if (currentGen === generation && loading.value === 0 && revealWindowOpen) {
                    unblockAll(batchTypes)
                }
            })
    }

    function ensureAbortSignal(): AbortSignal {
        abortController ??= new AbortController()
        return abortController.signal
    }

    /** 执行单个按需插件源，原地追加结果并记录命中条数 */
    async function runOnDemandProvider(provider: SearchProvider, key: string, currentGen: number, signal: AbortSignal): Promise<void> {
        onDemandChecked[provider.type] = {status: 'loading', count: 0}
        statuses[provider.type] = 'loading'
        loading.value++
        try {
            const list = await provider.search(key, TAKE_ALL, signal)
            if (currentGen !== generation || signal.aborted) {
                return
            }
            merge(list)
            statuses[provider.type] = 'loaded'
            onDemandChecked[provider.type] = {status: 'loaded', count: list.length}
            appendToRevealOrder(provider.type)
        } catch {
            if (currentGen !== generation || signal.aborted) {
                return
            }
            statuses[provider.type] = 'failed'
            onDemandChecked[provider.type] = {status: 'failed', count: 0}
        } finally {
            loading.value--
        }
    }

    function startSearch(value: string, immediate = false) {
        clearTimeout(timer)
        stopRevealTimer()
        abortController?.abort()
        abortController = undefined
        pending.value = false
        generation++
        searchedKeyword = value
        results.splice(0)
        clearMap(statuses)
        clearMap(onDemandChecked)
        batchProgress.value = {active: false, done: 0, total: 0}
        revealOrder.value = []
        recentOrderSnapshot.value = snapshotRecentOrder()

        if (!value.trim()) {
            return
        }
        const currentGen = generation
        const instant = autoInstantProviders()
        const asyncList = autoAsyncProviders()
        const batchTypes = asyncList.map(provider => provider.type)
        instant.forEach(provider => runProvider(provider, value, currentGen, batchTypes))
        if (asyncList.length === 0) {
            return
        }

        const dispatch = () => {
            pending.value = false
            if (currentGen !== generation || !keyword.value.trim()) {
                return
            }
            const signal = ensureAbortSignal()
            const targets = autoAsyncProviders()
            if (targets.length === 0) {
                return
            }
            const targetTypes = targets.map(provider => provider.type)
            startRevealWindow(targetTypes)
            // 先全部标记为 loading，再并发触发，确保前置源状态在首条微任务返回前就已就位
            targets.forEach(provider => {
                statuses[provider.type] = 'loading'
            })
            targets.forEach(provider => runProvider(provider, keyword.value, currentGen, targetTypes, signal))
        }

        if (immediate) {
            dispatch()
        } else {
            pending.value = true
            timer = setTimeout(dispatch, DEBOUNCE)
        }
    }

    watch(keyword, (value, oldValue) => {
        if ((!value.trim() || !oldValue?.trim()) && !drillAppId.value && options?.getCurrentAppId) {
            contextAppId.value = options.getCurrentAppId().trim()
        }
        startSearch(value, false)
    })

    // 冷启动抢输场景：用户在插件搜索源返回前输入关键词，待当前应用 / 钻入应用源就绪后自动补查一次
    watch(
        () => drillAppId.value ? drilledProviders.value : activeContextProviders.value,
        list => {
            if (pending.value || !keyword.value.trim() || searchedKeyword !== keyword.value || list.length === 0) {
                return
            }
            const missing = list.filter(provider => !statuses[provider.type])
            if (missing.length === 0) {
                return
            }
            const currentGen = generation
            const signal = ensureAbortSignal()
            const missingTypes = missing.map(provider => provider.type)
            missing.forEach(provider => {
                statuses[provider.type] = 'loading'
            })
            missing.forEach(provider => runProvider(provider, keyword.value, currentGen, missingTypes, signal))
        },
    )

    // 关键词已按全部类型搜过，选中分页远程类型后立即释放并补齐该类型的更多结果
    watch(action, type => {
        if (!type || !keyword.value.trim()) {
            return
        }
        if (statuses[type] === 'blocked') {
            statuses[type] = 'loaded'
            appendToRevealOrder(type)
        }
        const provider = providers.value.find(item => item.type === type)
        if (provider && provider.paginated !== false) {
            runProvider(provider, keyword.value, generation, [], abortController?.signal, true)
        }
    })

    // 结果确定后同步类型栏
    watch(() => searching.value ? null : (keyword.value.trim() ? resultTypes.value.join(',') : ''), signal => {
        if (signal === null) {
            return
        }
        tagTypes.value = keyword.value.trim() ? resultTypes.value : []
        if (action.value && !tagTypes.value.includes(action.value)) {
            action.value = ''
        }
    })

    /**
     * 同步当前所在的微应用上下文：
     * - 默认仅在搜索框为空且未钻入单应用时更新，避免弹窗保活切应用时打扰已有搜索结果
     * - force 为 true 时（如微应用显式带关键词调用 openSearch）直接绑定
     */
    function syncContextApp(appId: string, force = false) {
        if (force || (!keyword.value.trim() && !drillAppId.value)) {
            contextAppId.value = appId.trim()
        }
    }

    /** 钻入单个应用定向搜索（仅查询该应用的搜索源） */
    function drillIntoApp(appId: string) {
        const clean = appId.trim()
        if (!clean || !searchableAppIds.value.has(clean)) {
            return
        }
        options?.recordRecentSearchApp?.(clean)
        drillAppId.value = clean
        action.value = ''
        tagTypes.value = []
        if (keyword.value.trim()) {
            startSearch(keyword.value, true)
        }
    }

    /** 退出单应用定向搜索，回到全局搜索 */
    function exitDrillApp() {
        if (!drillAppId.value) {
            return
        }
        drillAppId.value = ''
        action.value = ''
        if (options?.getCurrentAppId && !keyword.value.trim()) {
            contextAppId.value = options.getCurrentAppId().trim()
        }
        if (keyword.value.trim()) {
            startSearch(keyword.value, true)
        } else {
            results.splice(0)
            revealOrder.value = []
            tagTypes.value = []
        }
    }

    /** 点击底部单个应用胶囊：未查则仅发 1 个请求并原地追加；已查且有结果则切到该标签 */
    function searchOnDemand(type: SearchType): void {
        if (!keyword.value.trim() || batchProgress.value.active) {
            return
        }
        const provider = remainingOnDemandProviders.value.find(item => item.type === type)
        if (!provider) {
            return
        }
        const existing = onDemandChecked[type]
        if (existing?.status === 'loading') {
            return
        }
        if (existing?.status === 'loaded') {
            if (existing.count > 0) {
                action.value = type
            }
            return
        }
        if (provider.appId) {
            options?.recordRecentSearchApp?.(provider.appId)
        }
        const signal = ensureAbortSignal()
        void runOnDemandProvider(provider, keyword.value, generation, signal)
    }

    /** 点击「搜索全部应用」：以 PLUGIN_SEARCH_CONCURRENCY 并发池分批查询所有未查过的剩余应用 */
    function searchAllOnDemand(): void {
        if (!keyword.value.trim() || batchProgress.value.active) {
            return
        }
        const queue = remainingOnDemandProviders.value.filter(provider => {
            const state = onDemandChecked[provider.type]
            return !state || state.status === 'failed'
        })
        if (queue.length === 0) {
            return
        }
        const currentGen = generation
        const signal = ensureAbortSignal()
        batchProgress.value = {active: true, done: 0, total: queue.length}
        let cursor = 0
        const workerCount = Math.min(PLUGIN_SEARCH_CONCURRENCY, queue.length)
        const workers = Array.from({length: workerCount}, async () => {
            while (cursor < queue.length) {
                if (currentGen !== generation || signal.aborted) {
                    return
                }
                const provider = queue[cursor++]!
                await runOnDemandProvider(provider, keyword.value, currentGen, signal)
                if (currentGen === generation && !signal.aborted) {
                    batchProgress.value = {
                        ...batchProgress.value,
                        done: batchProgress.value.done + 1,
                    }
                }
            }
        })
        void Promise.all(workers).finally(() => {
            if (currentGen === generation) {
                batchProgress.value = {...batchProgress.value, active: false}
            }
        })
    }

    /** 清空关键词、结果与类型栏 */
    function reset() {
        clearTimeout(timer)
        stopRevealTimer()
        abortController?.abort()
        abortController = undefined
        pending.value = false
        generation++
        searchedKeyword = ''
        keyword.value = ''
        drillAppId.value = ''
        results.splice(0)
        clearMap(statuses)
        clearMap(onDemandChecked)
        batchProgress.value = {active: false, done: 0, total: 0}
        revealOrder.value = []
        tagTypes.value = []
        action.value = ''
    }

    if (getCurrentScope()) {
        onScopeDispose(() => {
            clearTimeout(timer)
            stopRevealTimer()
            abortController?.abort()
        })
    }

    return {
        keyword,
        action,
        searching,
        items,
        groups,
        revealOrder,
        tagTypes,
        tagTabs,
        searchableAppIds,
        contextAppMeta,
        drillAppId,
        drillAppMeta,
        onDemandPills,
        totalOnDemandCount,
        batchProgress,
        syncContextApp,
        drillIntoApp,
        exitDrillApp,
        searchOnDemand,
        searchAllOnDemand,
        reset,
    }
}
