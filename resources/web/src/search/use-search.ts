/**
 * 全局搜索的状态：基于 Provider 注册表 + 有序防跳动揭示状态机（借鉴 Nextcloud Unified Search v36）
 * - instant 源（如已安装应用）：关键词变化时 0ms 立即出结果并进入 revealOrder，无需等待防抖
 * - async 源（任务 / 项目 / 消息 / 联系人 / 文件，及未来插件内容源）：防抖 500ms 后并发请求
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

type ProviderStatus = 'idle' | 'loading' | 'blocked' | 'loaded' | 'failed'

export interface SearchGroup {
    type: SearchType
    name: string
    translated: boolean
    items: SearchItem[]
    /** 被截断，或已到单次请求上限（可能还有更多） */
    more: boolean
}

export interface SearchTagTab {
    type: SearchType | ''
    name: string
    translated: boolean
}

function isAiBotMessage(item: SearchItem): boolean {
    return item.type === 'message' && item.raw.type === 'user' && isAiBotUser(item.raw)
}

function isPromiseLike<T>(value: T | Promise<T>): value is Promise<T> {
    return !!value && typeof (value as PromiseLike<T>).then === 'function'
}

/** @param groupLimit 「全部」下每类显示几条 */
export function useSearch(
    groupLimit: Ref<number>,
    hideAiBot: Ref<boolean>,
    providers: Ref<readonly SearchProvider[]> = searchProviders,
) {
    const keyword = ref('')
    const action = ref<SearchType | ''>('')
    const results = reactive<SearchItem[]>([])
    const statuses = reactive<Record<string, ProviderStatus>>({})
    const revealOrder = ref<SearchType[]>([])
    const pending = ref(false)
    const loading = ref(0)
    const tagTypes = ref<SearchType[]>([])

    let timer: ReturnType<typeof setTimeout> | undefined
    let revealTimer: ReturnType<typeof setTimeout> | undefined
    let revealWindowOpen = false
    let abortController: AbortController | undefined
    let generation = 0

    const searching = computed(() => pending.value || loading.value > 0)
    const keyItems = computed(() => results.filter(item => item.key === keyword.value && !(hideAiBot.value && isAiBotMessage(item))))
    const items = computed(() => action.value ? keyItems.value.filter(item => item.type === action.value) : keyItems.value)
    const resultTypes = computed<SearchType[]>(() => providers.value
        .map(provider => provider.type)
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
            const limit = action.value
                ? Infinity
                : (provider.allLimit !== undefined ? Math.min(groupLimit.value, provider.allLimit) : groupLimit.value)
            const more = !action.value && (list.length > limit || (provider.paginated !== false && list.length >= TAKE_ALL))
            return [{
                type: provider.type,
                name: provider.name,
                translated: provider.translated ?? false,
                items: list.slice(0, limit),
                more,
            }]
        })
    })

    function asyncProviderTypes(): SearchType[] {
        return providers.value.filter(provider => provider.mode === 'async').map(provider => provider.type)
    }

    function stopRevealTimer() {
        revealWindowOpen = false
        clearTimeout(revealTimer)
        revealTimer = undefined
    }

    function clearStatuses() {
        Object.keys(statuses).forEach(key => {
            delete statuses[key]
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
    function shouldBlockAsync(type: SearchType): boolean {
        if (!revealWindowOpen) {
            return false
        }
        const asyncTypes = asyncProviderTypes()
        const index = asyncTypes.indexOf(type)
        if (index <= 0) {
            return false
        }
        return asyncTypes.slice(0, index).some(prev => statuses[prev] === 'loading' || statuses[prev] === 'blocked')
    }

    /** 只升不降：前置高优先级源全部落位（loaded / failed）后，按优先级顺次释放 blocked 源 */
    function reconcileBlocked() {
        for (const type of asyncProviderTypes()) {
            if (statuses[type] !== 'blocked') {
                continue
            }
            if (!shouldBlockAsync(type)) {
                statuses[type] = 'loaded'
                appendToRevealOrder(type)
            }
        }
    }

    /** 揭示窗口关闭（超时或全员完成）：释放所有被暂扣的分组 */
    function unblockAll() {
        stopRevealTimer()
        for (const type of asyncProviderTypes()) {
            if (statuses[type] === 'blocked') {
                statuses[type] = 'loaded'
                appendToRevealOrder(type)
            }
        }
    }

    function startRevealWindow() {
        stopRevealTimer()
        revealWindowOpen = true
        revealTimer = setTimeout(unblockAll, REVEAL_WINDOW_MS)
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

    function runProvider(provider: SearchProvider, key: string, currentGen: number, signal?: AbortSignal, keepVisible = false) {
        const take = action.value === provider.type || provider.paginated === false ? TAKE_TYPE : TAKE_ALL
        let output: SearchItem[] | Promise<SearchItem[]>
        try {
            output = provider.search(key, take, signal)
        } catch {
            if (currentGen === generation) {
                statuses[provider.type] = 'failed'
                reconcileBlocked()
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
                    const blocked = shouldBlockAsync(provider.type)
                    statuses[provider.type] = blocked ? 'blocked' : 'loaded'
                    if (!blocked) {
                        appendToRevealOrder(provider.type)
                    }
                }
                reconcileBlocked()
            })
            .catch(() => {
                if (currentGen !== generation || signal?.aborted) {
                    return
                }
                if (!keepVisible) {
                    statuses[provider.type] = 'failed'
                }
                reconcileBlocked()
            })
            .finally(() => {
                loading.value--
                if (currentGen === generation && loading.value === 0 && revealWindowOpen) {
                    unblockAll()
                }
            })
    }

    watch(keyword, value => {
        clearTimeout(timer)
        stopRevealTimer()
        abortController?.abort()
        abortController = undefined
        pending.value = false
        generation++
        results.splice(0)
        clearStatuses()
        revealOrder.value = []

        if (!value.trim()) {
            return
        }
        const currentGen = generation
        const instant = providers.value.filter(provider => provider.mode === 'instant')
        const asyncList = providers.value.filter(provider => provider.mode === 'async')
        instant.forEach(provider => runProvider(provider, value, currentGen))
        if (asyncList.length === 0) {
            return
        }
        pending.value = true
        timer = setTimeout(() => {
            pending.value = false
            if (currentGen !== generation || !keyword.value.trim()) {
                return
            }
            abortController = new AbortController()
            const {signal} = abortController
            const targets = providers.value.filter(provider => provider.mode === 'async')
            if (targets.length === 0) {
                return
            }
            startRevealWindow()
            // 先全部标记为 loading，再并发触发，确保前置源状态在首条微任务返回前就已就位
            targets.forEach(provider => {
                statuses[provider.type] = 'loading'
            })
            targets.forEach(provider => runProvider(provider, keyword.value, currentGen, signal))
        }, DEBOUNCE)
    })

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
            runProvider(provider, keyword.value, generation, abortController?.signal, true)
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

    /** 清空关键词、结果与类型栏 */
    function reset() {
        clearTimeout(timer)
        stopRevealTimer()
        abortController?.abort()
        abortController = undefined
        pending.value = false
        generation++
        keyword.value = ''
        results.splice(0)
        clearStatuses()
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

    return {keyword, action, searching, items, groups, revealOrder, tagTypes, tagTabs, reset}
}
