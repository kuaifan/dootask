/**
 * 「加载更多」分页列表：load() 清空后从第 1 页重新取（之前没回来的请求作废），more() 取下一页（请求期间忽略）
 */
import {reactive} from 'vue'
import {alertApiError} from '@/api/feedback'
import type {Paged} from './api'

export interface PagedList<T> {
    list: T[]
    hasMore: boolean
    loading: boolean
    /** 取过至少一页（标签页懒加载用） */
    loaded: boolean
    load(): Promise<void>
    more(): Promise<void>
}

export function usePagedList<T>(fetch: (page: number) => Promise<Paged<T>>): PagedList<T> {
    let page = 0
    let seq = 0

    async function fetchPage(next: number) {
        const current = ++seq
        state.loading = true
        try {
            const data = await fetch(next)
            if (current !== seq) {
                return
            }
            state.list = next === 1 ? data.data : [...state.list, ...data.data]
            state.hasMore = !!data.next_page_url
            state.loaded = true
            page = next
        } catch (error) {
            if (current === seq) {
                alertApiError(error)
            }
        } finally {
            if (current === seq) {
                state.loading = false
            }
        }
    }

    const state: PagedList<T> = reactive({
        list: [],
        hasMore: false,
        loading: false,
        loaded: false,
        load: () => {
            state.list = []
            state.hasMore = false
            return fetchPage(1)
        },
        more: () => state.loading ? Promise.resolve() : fetchPage(page + 1),
    }) as PagedList<T>

    return state
}
