/**
 * 选择会员的数据：部门树、团队项目、成员分页、远程搜索（每次打开重新取）
 * - 成员：users/search 每页 100 人，滚到离底部 200px 续页；全选时先取完剩下的页
 * - 搜索：停止输入 300ms 后搜，最多 50 人，同一关键词只搜一次
 * - 取到的成员顺手存进用户基础资料，头像不用再查
 */
import {reactive, ref, shallowRef} from 'vue'
import {get} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {useUserBasicStore} from '@/user/basic'
import {isAiBotUser} from '@/user/bot'
import type {DepartmentData, SearchUser} from './items'

export interface SearchPage {
    data: SearchUser[]
    current_page: number
    last_page: number
    total: number
}

interface ProjectPage {
    data: {id: number, name: string, userid_list: number[]}[]
    current_page: number
    last_page: number
}

export interface ProjectItem {
    id: number
    name: string
    userid_list: number[]
}

export interface MemberState {
    list: SearchUser[]
    page: number
    last: number
    /** 服务端给的总人数，第一页回来前为 null */
    total: number | null
    loading: boolean
}

/** 成员列表的范围（users/search 的 keys） */
export type MemberKeys = Record<string, string | number>

const PAGE_SIZE = 100
const SEARCH_DELAY = 300
const SEARCH_TAKE = 50

export interface SelectDataOptions {
    hideAiBot: () => boolean
}

/** 我参与的团队项目（带成员 ID），取完所有页；stop 返回 true 时提前结束 */
export async function fetchTeamProjects(stop: () => boolean = () => false): Promise<ProjectItem[]> {
    const list: ProjectItem[] = []
    for (let page = 1; ; page++) {
        const {data} = await get<ProjectPage>('project/lists', {type: 'team', getuserid: 'yes', getstatistics: 'no', page, pagesize: PAGE_SIZE})
        list.push(...data.data.map(({id, name, userid_list}) => ({id, name, userid_list})))
        if (stop() || data.current_page >= data.last_page) {
            return list
        }
    }
}

/** 成员一页：按拼音排序，带部门 */
export async function fetchMemberPage(keys: MemberKeys, page: number): Promise<SearchPage> {
    return (await get<SearchPage>('users/search', {keys, sorts: {az: 'asc'}, page, pagesize: PAGE_SIZE, with_department: 1})).data
}

/** 按名字、邮箱、拼音、职位搜成员，最多 50 人 */
export async function searchMembers(keys: MemberKeys, key: string): Promise<SearchUser[]> {
    const {data} = await get<SearchUser[]>('users/search', {keys: {...keys, key}, take: SEARCH_TAKE, with_department: 1})
    return Array.isArray(data) ? data : []
}

export function useSelectData(options: SelectDataOptions) {
    const basic = useUserBasicStore()
    const departmentData = shallowRef<DepartmentData | null>(null)
    const projects = shallowRef<ProjectItem[] | null>(null)
    const members = reactive(new Map<string, MemberState>())
    const searchResults = reactive(new Map<string, SearchUser[]>())
    const searchLoading = ref(false)
    let searchTimer: ReturnType<typeof setTimeout> | undefined
    /** 最近一次要搜的关键词：旧关键词的结果回来时不收起加载状态 */
    let searchKey = ''
    /** 每次打开加一，关掉后回来的旧请求丢弃 */
    let session = 0

    const visibleUsers = (list: SearchUser[]) => {
        list.forEach(user => basic.save(user))
        return options.hideAiBot() ? list.filter(user => !isAiBotUser(user)) : list
    }

    function reset() {
        session++
        clearTimeout(searchTimer)
        departmentData.value = null
        projects.value = null
        members.clear()
        searchResults.clear()
        searchLoading.value = false
    }

    async function loadDepartments() {
        const current = session
        try {
            const {data} = await get<DepartmentData>('contacts/departments')
            if (current === session) {
                departmentData.value = data
            }
        } catch (error) {
            console.warn('[user-select]', error)
        }
    }

    async function loadProjects() {
        const current = session
        try {
            const list = await fetchTeamProjects(() => current !== session)
            if (current === session) {
                projects.value = list
            }
        } catch (error) {
            console.warn('[user-select]', error)
        }
    }

    /** 取某个成员列表的下一页（第一页在进入时取） */
    async function loadMembers(key: string, keys: MemberKeys): Promise<void> {
        let state = members.get(key)
        if (!state) {
            members.set(key, {list: [], page: 0, last: 1, total: null, loading: false})
            state = members.get(key)!
        }
        if (state.loading || state.page >= state.last) {
            return
        }
        const current = session
        state.loading = true
        try {
            const data = await fetchMemberPage(keys, state.page + 1)
            if (current !== session) {
                return
            }
            state.list = [...state.list, ...visibleUsers(data.data)]
            state.page = data.current_page
            state.last = data.last_page
            state.total = data.total
        } catch (error) {
            state.last = state.page
            toastApiError(error)
        } finally {
            state.loading = false
        }
    }

    /** 取完剩下的页（全选前） */
    async function loadAllMembers(key: string, keys: MemberKeys): Promise<void> {
        const state = members.get(key)
        while (state && state.page < state.last) {
            const page = state.page
            await loadMembers(key, keys)
            if (state.page === page) {
                break
            }
        }
    }

    /** 远程搜索成员；key 为空或已搜过时只收起加载状态 */
    function search(key: string, keys: MemberKeys) {
        clearTimeout(searchTimer)
        searchKey = key
        if (!key || searchResults.has(key)) {
            searchLoading.value = false
            return
        }
        const current = session
        searchLoading.value = true
        searchTimer = setTimeout(async () => {
            try {
                const data = await searchMembers(keys, key)
                if (current === session) {
                    searchResults.set(key, visibleUsers(data))
                }
            } catch (error) {
                toastApiError(error)
            } finally {
                if (current === session && searchKey === key) {
                    searchLoading.value = false
                }
            }
        }, SEARCH_DELAY)
    }

    return {departmentData, projects, members, searchResults, searchLoading, reset, loadDepartments, loadProjects, loadMembers, loadAllMembers, search}
}
