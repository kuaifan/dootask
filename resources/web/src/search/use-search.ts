/**
 * 全局搜索的状态：关键词防抖、五类同时搜、结果合并、类型栏、分组
 * - 关键词变化 500ms 后五类一起搜（类型栏要知道哪些类型有结果）；「全部」下每类取 10 条，选中的类型取 50 条
 * - 选中某类时补搜该类的更多结果
 * - 类型栏只列出有结果的类型；搜索中保持不动，结果确定后再更新，避免闪烁
 * - hideAiBot 时去掉消息结果里的 AI 机器人单聊（App 隐藏 AI 时）
 */
import {computed, reactive, ref, watch, type Ref} from 'vue'
import {isAiBotUser} from '@/user/bot'
import {searchSources, SEARCH_TYPES, type SearchItem, type SearchType} from './sources'

const DEBOUNCE = 500
const TAKE_ALL = 10
const TAKE_TYPE = 50

export interface SearchGroup {
    type: SearchType
    name: string
    items: SearchItem[]
    /** 被截断，或已到单次请求上限（可能还有更多） */
    more: boolean
}

function isAiBotMessage(item: SearchItem): boolean {
    return item.type === 'message' && item.raw.type === 'user' && isAiBotUser(item.raw)
}

/** @param groupLimit 「全部」下每类显示几条 */
export function useSearch(groupLimit: Ref<number>, hideAiBot: Ref<boolean>) {
    const keyword = ref('')
    const action = ref<SearchType | ''>('')
    const results = reactive<SearchItem[]>([])
    const pending = ref(false)
    const loading = ref(0)
    const tagTypes = ref<SearchType[]>([])
    let timer: ReturnType<typeof setTimeout> | undefined

    const searching = computed(() => pending.value || loading.value > 0)
    const keyItems = computed(() => results.filter(item => item.key === keyword.value && !(hideAiBot.value && isAiBotMessage(item))))
    const items = computed(() => action.value ? keyItems.value.filter(item => item.type === action.value) : keyItems.value)
    const resultTypes = computed(() => SEARCH_TYPES.map(({type}) => type).filter(type => keyItems.value.some(item => item.type === type)))

    const groups = computed<SearchGroup[]>(() => {
        const limit = action.value ? Infinity : groupLimit.value
        return SEARCH_TYPES.flatMap(({type, name}) => {
            const list = items.value.filter(item => item.type === type)
            if (list.length === 0) {
                return []
            }
            return [{type, name, items: list.slice(0, limit), more: !action.value && (list.length > limit || list.length >= TAKE_ALL)}]
        })
    })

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

    function searchType(type: SearchType) {
        loading.value++
        searchSources[type](keyword.value, action.value === type ? TAKE_TYPE : TAKE_ALL)
            .then(merge)
            .catch(() => {})
            .finally(() => {
                loading.value--
            })
    }

    watch(keyword, value => {
        clearTimeout(timer)
        pending.value = false
        if (!value.trim()) {
            return
        }
        pending.value = true
        timer = setTimeout(() => {
            pending.value = false
            if (keyword.value.trim()) {
                SEARCH_TYPES.forEach(({type}) => searchType(type))
            }
        }, DEBOUNCE)
    })

    // 关键词已按全部类型搜过，选中类型后只需补齐该类型的更多结果
    watch(action, type => {
        if (type && keyword.value.trim()) {
            searchType(type)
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
        pending.value = false
        keyword.value = ''
        results.splice(0)
        tagTypes.value = []
        action.value = ''
    }

    return {keyword, action, searching, items, groups, tagTypes, reset}
}
