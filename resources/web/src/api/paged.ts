/**
 * 分页列表（抽屉里的表格 + 分页共用）：页码、每页条数、总数、加载状态、无数据文字
 * - fetch(page, pagesize) 返回后端分页结构；失败时清空提示「数据加载失败」，无数据提示可用 empty 换掉默认的「没有相关的数据」
 * - search() 回到第 1 页重拉；setPageSize 改条数后回到第 1 页
 * - 同时发出多次时只认最后一次的结果
 */
import {computed, ref, shallowRef} from 'vue'
import {$L} from '@/i18n'

export interface PageData<T> {
    current_page: number
    total: number
    data: T[]
}

const DEFAULT_PAGE_SIZE = 20

export function usePagedList<T>(fetch: (page: number, pagesize: number) => Promise<PageData<T>>, empty = () => $L('没有相关的数据')) {
    const page = ref(1)
    const pageSize = ref(DEFAULT_PAGE_SIZE)
    const total = ref(0)
    const list = shallowRef<T[]>([])
    const pending = ref(0)
    const failed = ref(false)

    const loading = computed(() => pending.value > 0)
    const emptyText = computed(() => failed.value ? $L('数据加载失败') : empty())

    let seq = 0

    async function load(): Promise<void> {
        const current = ++seq
        pending.value++
        try {
            const data = await fetch(Math.max(page.value, 1), pageSize.value)
            if (current === seq) {
                page.value = data.current_page
                total.value = data.total
                list.value = data.data
                failed.value = false
            }
        } catch (error) {
            if (current === seq) {
                failed.value = true
            }
            console.warn('[paged]', error)
        } finally {
            pending.value--
        }
    }

    function search(): Promise<void> {
        page.value = 1
        return load()
    }

    function setPage(value: number): Promise<void> {
        page.value = value
        return load()
    }

    function setPageSize(value: number): Promise<void> {
        pageSize.value = value
        page.value = 1
        return load()
    }

    return {page, pageSize, total, list, loading, emptyText, load, search, setPage, setPageSize}
}
