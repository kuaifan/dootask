/**
 * 部门总览数据（页头的人数角标、摘要、更新时间与总览内容共用）
 * - 统计 dashboard/team/stats：60 秒内复用，回到页面时过期才重拉；立即刷新带 refresh=1 让后端重算
 * - 重点关注 dashboard/team/tasks：每种条件（含附加筛选）分开缓存，切回来不重拉；分页 20
 * - 部门范围变化：清空统计和列表缓存、清掉附加筛选，总览在显示时立即重拉
 * - 请求带令牌：范围变了或有更新的请求时丢弃旧结果
 */
import {defineStore} from 'pinia'
import {computed, reactive, ref, watch} from 'vue'
import {ApiError, get} from '@/api/client'
import {useOwnerViewStore} from '@/project/owner-view'
import {toast} from '@/ui/toast'
import {dashboardPrefs, setDashboardFocus} from './preferences'
import {emptyStats, type FocusType, type TeamFilter, type TeamStats, type TeamTask} from './team-rules'

export const TEAM_REUSE_SECONDS = 60
const PAGE_SIZE = 20

export interface TeamList {
    list: TeamTask[]
    page: number
    total: number
    hasMore: boolean
    loading: boolean
    /** 强制刷新且已有数据：后台刷新，不显示加载圈 */
    silent: boolean
}

interface Paginated {
    data?: TeamTask[]
    current_page?: number
    last_page?: number
    total?: number
}

const EMPTY_LIST: TeamList = {list: [], page: 1, total: 0, hasMore: false, loading: true, silent: false}

function warn(error: unknown) {
    if (error instanceof ApiError && !error.handled && error.message) {
        toast.warning(error.message)
    }
}

export const useDashboardTeamStore = defineStore('dashboardTeam', () => {
    const ownerView = useOwnerViewStore()

    const stats = ref<TeamStats>(emptyStats())
    const statsLoading = ref(false)
    const statsLoadedAt = ref(0)
    const filter = ref<TeamFilter | null>(null)
    const lists = reactive(new Map<string, TeamList>())
    /** 总览正在显示（含被缓存隐藏的），范围变化时据此决定是否立即重拉 */
    const alive = ref(0)

    let statsToken = 0
    const listTokens = new Map<string, number>()

    const scopeKey = computed(() => [...ownerView.ids].sort((a, b) => a - b).join(',') || 'all')
    const currentKey = computed(() => filter.value
        ? `${scopeKey.value}|${filter.value.kind}:${filter.value.value}`
        : `${scopeKey.value}|type:${dashboardPrefs.focus}`)
    const currentList = computed(() => lists.get(currentKey.value) ?? EMPTY_LIST)
    /** 首次加载（还没有统计结果） */
    const statsFirstLoading = computed(() => statsLoading.value && statsLoadedAt.value === 0)

    function scopeParams(): Record<string, string> {
        return ownerView.ids.length > 0 ? {department_owner_ids: ownerView.ids.join(',')} : {}
    }

    async function loadStats(force = false): Promise<boolean> {
        if (statsLoading.value) {
            return false
        }
        if (!force && statsLoadedAt.value > 0 && Date.now() - statsLoadedAt.value < TEAM_REUSE_SECONDS * 1000) {
            return true
        }
        const scope = scopeKey.value
        const token = ++statsToken
        statsLoading.value = true
        try {
            const {data} = await get<Partial<TeamStats>>('dashboard/team/stats', {...scopeParams(), ...force ? {refresh: 1} : {}})
            if (scope !== scopeKey.value || token !== statsToken) {
                return false
            }
            stats.value = {...emptyStats(), ...data}
            statsLoadedAt.value = Date.now()
            return true
        } catch (error) {
            if (scope === scopeKey.value && token === statsToken) {
                statsLoadedAt.value = 0
                warn(error)
            }
            return false
        } finally {
            if (token === statsToken) {
                statsLoading.value = false
            }
        }
    }

    function listParams(page: number): Record<string, string | number> {
        const params: Record<string, string | number> = {...scopeParams(), page, pagesize: PAGE_SIZE}
        const current = filter.value
        if (current?.kind === 'member') {
            params['member_id'] = current.value
        } else if (current?.kind === 'level') {
            params['level'] = current.value
        } else {
            params['type'] = current?.value ?? dashboardPrefs.focus
        }
        return params
    }

    async function loadList(page = 1, force = false): Promise<void> {
        const key = currentKey.value
        const prev = lists.get(key)
        if (prev?.loading || (page === 1 && !force && prev)) {
            return
        }
        const previous = page > 1 || force ? prev?.list ?? [] : []
        const scope = scopeKey.value
        const token = (listTokens.get(key) ?? 0) + 1
        listTokens.set(key, token)
        lists.set(key, {
            list: previous,
            page,
            total: prev?.total ?? 0,
            hasMore: false,
            loading: true,
            silent: force && previous.length > 0,
        })
        try {
            const {data} = await get<Paginated>('dashboard/team/tasks', listParams(page))
            if (scope !== scopeKey.value || token !== listTokens.get(key)) {
                return
            }
            const rows = data.data ?? []
            const current = data.current_page ?? page
            lists.set(key, {
                list: page > 1 ? [...previous, ...rows] : rows,
                page: current,
                total: data.total ?? 0,
                hasMore: current < (data.last_page ?? 1),
                loading: false,
                silent: false,
            })
        } catch (error) {
            if (scope !== scopeKey.value || token !== listTokens.get(key)) {
                return
            }
            lists.set(key, {
                list: previous,
                page: prev?.page ?? 1,
                total: prev?.total ?? 0,
                hasMore: prev?.hasMore ?? false,
                loading: false,
                silent: false,
            })
            if (previous.length === 0) {
                warn(error)
            }
        }
    }

    /** 统计（过期才拉）+ 当前列表（没缓存才拉）；force 时都重拉 */
    function loadAll(force = false): Promise<boolean> {
        const request = loadStats(force)
        void loadList(1, force)
        return request
    }

    function loadMore() {
        const current = currentList.value
        if (!current.loading && current.hasMore) {
            void loadList(current.page + 1)
        }
    }

    function setFocus(type: FocusType) {
        filter.value = null
        setDashboardFocus(type)
        void loadList()
    }

    function setFilter(value: TeamFilter) {
        filter.value = value
        void loadList()
    }

    function clearFilter() {
        filter.value = null
        void loadList()
    }

    watch(scopeKey, () => {
        statsToken++
        statsLoading.value = false
        stats.value = emptyStats()
        statsLoadedAt.value = 0
        lists.clear()
        listTokens.clear()
        filter.value = null
        if (alive.value > 0) {
            void loadAll(true)
        }
    })

    return {
        stats,
        statsLoading,
        statsLoadedAt,
        statsFirstLoading,
        filter,
        currentList,
        scopeKey,
        alive,
        loadAll,
        loadMore,
        setFocus,
        setFilter,
        clearFilter,
    }
})
