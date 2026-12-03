/**
 * 通讯录数据
 * - 显示方式（按字母 / 按部门）是个人偏好，存 IndexedDB 的 messengerContactsViewMode（与旧版同一个键）
 * - 按字母：users/search 每页 50 人，滚到底续页；24 小时内再进来只增量更新（updated_time），否则重新加载
 * - 搜索（两种方式都按字母显示）：本地先过滤，停止输入 600ms 后再到服务端搜，结果并进本地列表；
 *   部门方式下搜过，切回字母方式时重新加载（本地列表只有部分人）
 * - 按部门：contacts/departments 取部门树，首次展开顶级部门；每次展开都刷新该部门成员（有旧数据时静默更新）
 */
import {computed, reactive, ref, toValue, watch, type MaybeRefOrGetter} from 'vue'
import {get} from '@/api/client'
import {$L} from '@/i18n'
import {idbGet, idbSet} from '@/storage/idb'
import {groupByDepartment, groupByLetter, initialExpanded, matchContact, upsertContacts, type Contact, type DepartmentTree} from './groups'

export type ContactsViewMode = 'list' | 'department'

declare module '@/storage/idb' {
    interface IdbSchema {
        messengerContactsViewMode: ContactsViewMode
    }
}

interface SearchPage {
    data: Contact[]
    current_page: number
    last_page: number
    total: number
}

const PAGE_SIZE = 50
const MEMBER_PAGE_SIZE = 100
/** 部门成员最多翻多少页 */
const MEMBER_MAX_PAGES = 200
const RELOAD_SECONDS = 24 * 3600
const UPDATE_DELAY = 1000
const SEARCH_DELAY = 600

export const contactsViewMode = ref<ContactsViewMode>('list')

let modeRead: Promise<void> | undefined

/** 通讯录在分包里，赶不上启动时的缓存读取，第一次用到时再读 */
function readViewMode(): Promise<void> {
    modeRead ??= idbGet('messengerContactsViewMode').then(mode => {
        contactsViewMode.value = mode === 'department' ? 'department' : 'list'
    })
    return modeRead
}

export function toggleContactsViewMode(): void {
    contactsViewMode.value = contactsViewMode.value === 'department' ? 'list' : 'department'
    void idbSet('messengerContactsViewMode', contactsViewMode.value)
}

const now = () => Math.floor(Date.now() / 1000)

export function useContacts(keyword: MaybeRefOrGetter<string>) {
    const key = computed(() => toValue(keyword).trim())
    const departmentMode = computed(() => contactsViewMode.value === 'department' && !key.value)

    // 按字母
    const users = ref<Contact[] | null>(null)
    const total = ref(0)
    const page = ref(1)
    const hasMore = ref(false)
    const listLoading = ref(0)
    /** 本地列表只有部分人（部门方式下搜索过） */
    let partial = false
    let lastTime = 0
    let updateTimer: ReturnType<typeof setTimeout> | undefined

    async function loadPage(target: number) {
        if (contactsViewMode.value === 'department') {
            partial = true
        }
        const search = key.value
        listLoading.value++
        try {
            const {data} = await get<SearchPage>('users/search', {keys: {key: search}, sorts: {az: 'asc'}, page: target, pagesize: PAGE_SIZE})
            if (!search) {
                total.value = data.total
            }
            users.value = [...users.value ?? [], ...data.data.filter(({userid}) => !users.value?.some(item => item.userid === userid))]
            page.value = data.current_page
            hasMore.value = data.current_page < data.last_page
        } catch (error) {
            console.warn('[contacts]', error)
            if (!search) {
                total.value = 0
            }
            hasMore.value = false
        } finally {
            listLoading.value--
            lastTime = now()
        }
    }

    /** 列表快到底时续下一页（搜索时也续，服务端按关键词分页） */
    function loadMore() {
        if (!departmentMode.value && listLoading.value === 0 && hasMore.value) {
            void loadPage(page.value + 1)
        }
    }

    function scheduleUpdate() {
        clearTimeout(updateTimer)
        updateTimer = setTimeout(async () => {
            if (contactsViewMode.value !== 'list' || users.value === null) {
                return
            }
            try {
                const {data} = await get<Contact[]>('users/search', {updated_time: lastTime, take: 100})
                users.value = upsertContacts(users.value ?? [], data)
            } catch (error) {
                console.warn('[contacts]', error)
            } finally {
                lastTime = now()
            }
        }, UPDATE_DELAY)
    }

    // 按部门
    const tree = ref<DepartmentTree | null>(null)
    const expanded = reactive(new Set<number>())
    const members = reactive(new Map<number, {list: Contact[], loading: boolean}>())
    const departmentLoading = ref(0)

    async function loadMembers(id: number) {
        let state = members.get(id)
        if (state?.loading) {
            return
        }
        if (!state) {
            members.set(id, {list: [], loading: true})
            state = members.get(id)!
        } else {
            state.loading = true
        }
        const list: Contact[] = []
        try {
            for (let target = 1; target <= MEMBER_MAX_PAGES; target++) {
                const {data} = await get<SearchPage>('users/search', {keys: {departments: String(id)}, sorts: {az: 'asc'}, page: target, pagesize: MEMBER_PAGE_SIZE})
                list.push(...data.data)
                if (data.current_page >= data.last_page) {
                    break
                }
            }
            state.list = list
        } catch (error) {
            console.warn('[contacts]', error)
        } finally {
            state.loading = false
        }
    }

    async function loadDepartments() {
        departmentLoading.value++
        try {
            const {data} = await get<DepartmentTree>('contacts/departments')
            if (tree.value === null) {
                initialExpanded(data).forEach(id => expanded.add(id))
            }
            tree.value = data
            expanded.forEach(id => void loadMembers(id))
        } catch (error) {
            console.warn('[contacts]', error)
        } finally {
            departmentLoading.value--
        }
    }

    function toggleDepartment(id: number) {
        if (expanded.has(id)) {
            expanded.delete(id)
        } else {
            expanded.add(id)
            void loadMembers(id)
        }
    }

    /** 进入通讯录、切换显示方式时调用 */
    async function load() {
        await readViewMode()
        if (contactsViewMode.value === 'department') {
            void loadDepartments()
            return
        }
        if (partial || now() - lastTime > RELOAD_SECONDS) {
            users.value = null
            partial = false
        }
        if (users.value === null) {
            void loadPage(1)
        } else {
            scheduleUpdate()
        }
    }

    function stop() {
        clearTimeout(updateTimer)
    }

    // 搜索：停止输入一会儿后到服务端搜（期间算加载中）
    watch(key, value => {
        if (!value) {
            return
        }
        listLoading.value++
        setTimeout(() => {
            if (key.value === value) {
                void loadPage(1)
            }
            listLoading.value--
        }, SEARCH_DELAY)
    })

    const filtered = computed(() => {
        const list = users.value ?? []
        return key.value ? list.filter(user => matchContact(user, key.value)) : list
    })

    const groups = computed(() => {
        if (departmentMode.value) {
            return tree.value ? groupByDepartment(tree.value, expanded, members, $L('默认部门')) : []
        }
        return groupByLetter(filtered.value, key.value)
    })

    const loading = computed(() => listLoading.value > 0 || departmentLoading.value > 0)

    /** 底部的人数 */
    const count = computed(() => {
        if (key.value) {
            return filtered.value.length
        }
        return departmentMode.value ? tree.value?.total ?? 0 : total.value
    })

    return {key, departmentMode, groups, loading, count, load, loadMore, stop, toggleDepartment}
}
