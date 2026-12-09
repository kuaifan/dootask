/**
 * 我参与的项目（侧边栏项目列表、项目页共用）
 * - 存 IndexedDB 的 cacheProjects（与旧版同一个键），首屏先显示缓存
 * - project/lists 增量拉取：只取上次之后更新的项目和删除的 ID；负责人视角开启时整体重拉
 *   （所管部门成员加入别的项目不会推送，增量拉不到）
 * - 保存时把附带的列表（project_column）存到列表数据，并同步项目群聊的名称和群信息
 * - 删除项目时一并删掉它的任务和列表
 * - 写入和删除同步到其他窗口（Electron，见 app/window-sync.ts）
 * - 基础数据拉取（含窗口回到前台）、项目推送时刷新
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {get, post} from '@/api/client'
import {incremental, resetIncremental} from '@/api/incremental'
import {onBasicData} from '@/app/basic-data'
import {onCacheRead} from '@/app/cache'
import {putRecords, removeRecords, windowSync} from '@/app/window-sync'
import {onSocket} from '@/realtime/socket'
import {idbGet, idbSaveLater} from '@/storage/idb'
import {useDialogStore} from '@/dialog/store'
import {useTaskStore} from '@/task/store'
import {useUserStore} from '@/user/store'
import {useColumnStore, type ProjectColumn} from './columns'
import {useOwnerViewStore} from './owner-view'

/** 用到哪个字段再登记类型 */
export interface Project {
    id: number
    name: string
    desc?: string
    userid?: number
    /** 主负责人 */
    owner_userid?: number
    /** 项目管理员（副负责人） */
    deputy_userids?: number[]
    dialog_id?: number
    top_at?: string | null
    sort?: number | null
    personal?: number
    /** 负责人视角下只读 */
    department_readonly?: boolean
    owner?: number
    task_num?: number
    task_complete?: number
    task_percent?: number
    task_my_num?: number
    task_my_complete?: number
    task_my_percent?: number
    /** close：任务模板只用本项目的 */
    task_template_share?: string
    created_at?: string
    archived_at?: string | null
    /** 归档人（0 为系统自动归档） */
    archived_userid?: number
    project_user?: Array<{userid: number, owner?: number, [key: string]: unknown}>
    [key: string]: unknown
}

interface ProjectPage {
    data: Project[]
    total: number
    total_all: number
    current_page: number
    deleted_id?: number[]
}

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheProjects: Project[]
    }
}

declare module '@/realtime/socket' {
    interface SocketMessages {
        project: {action: 'add' | 'update' | 'recovery' | 'detail' | 'delete' | 'archived' | 'sort', data: Project}
    }
}

export const useProjectStore = defineStore('project', () => {
    const projects = ref<Project[]>([])
    /** 我参与的项目总数（含未拉取到本地的） */
    const total = ref(0)
    /** 正在拉取（超过 2 秒才算，用来显示转圈） */
    const loading = ref(0)
    /** 项目页正在拉项目、列表、任务（项目页标题旁的转圈） */
    const pageLoading = ref(0)

    function persist() {
        idbSaveLater('cacheProjects', projects.value, 600)
    }

    const remote = windowSync('project', {
        put(list: Project[]) {
            total.value += putRecords(projects, list)
            persist()
        },
        remove(ids: number[]) {
            total.value = Math.max(0, total.value - removeRecords(projects, ids))
            persist()
        },
    })

    function find(id: number): Project | undefined {
        return projects.value.find(project => project.id === id)
    }

    function save(data: Project | Project[]) {
        const dialogs = useDialogStore()
        const changed: Project[] = []
        for (const {project_column: columns, ...item} of Array.isArray(data) ? data : [data]) {
            if (Array.isArray(columns)) {
                useColumnStore().save(columns as ProjectColumn[])
            }
            const id = Number(item.id)
            const index = projects.value.findIndex(project => project.id === id)
            if (index > -1) {
                projects.value[index] = {...projects.value[index]!, ...item, id}
            } else {
                projects.value.push({project_user: [], ...item, id})
                total.value++
            }
            changed.push(find(id)!)
            dialogs.syncGroup('project', id, item)
        }
        persist()
        remote.put(changed)
    }

    /** 从本地删掉项目和它的任务、列表 */
    function forget(ids: number[]) {
        const removed = projects.value.filter(project => ids.includes(project.id))
        if (removed.length === 0) {
            return
        }
        for (const {id} of removed) {
            useTaskStore().forgetProject(id)
            useColumnStore().forgetProject(id)
        }
        projects.value = projects.value.filter(project => !ids.includes(project.id))
        total.value = Math.max(0, total.value - removed.length)
        persist()
        remote.remove(removed.map(({id}) => id))
    }

    /** 拉项目列表（只拉一页，同旧版）；keys 按名称搜索；replace 时不用增量、拉完整体替换本地列表 */
    async function load(options: {keys?: {name: string}, replace?: boolean} = {}): Promise<Project[]> {
        if (!useUserStore().userId) {
            projects.value = []
            return []
        }
        const replace = options.replace ?? (!options.keys && useOwnerViewStore().enabled)
        if (replace || (!options.keys && projects.value.length === 0)) {
            resetIncremental('projects')
        }
        const sync = incremental('projects', options.keys ? {keys: options.keys} : {}, 'cacheProjects')
        const slow = setTimeout(() => loading.value++, 2000)
        try {
            const {data} = await get<ProjectPage>('project/lists', sync.query)
            if (replace) {
                projects.value = []
                total.value = 0
            }
            save(data.data)
            forget(sync.save(data))
            total.value = data.total_all
            return data.data
        } finally {
            clearTimeout(slow)
            loading.value = Math.max(0, loading.value - 1)
        }
    }

    /** 拉一个项目（含列表） */
    async function loadOne(id: number): Promise<Project> {
        pageLoading.value++
        try {
            const {data} = await get<Project>('project/one', {project_id: id})
            save(data)
            return find(id) ?? data
        } finally {
            pageLoading.value--
        }
    }

    /** 归档 / 删除 / 退出项目：成功后从本地删掉，失败时重新拉一次项目 */
    async function leave(path: 'project/archived' | 'project/remove' | 'project/exit', id: number): Promise<string> {
        try {
            const {msg} = await get(path, {project_id: id})
            forget([id])
            return msg
        } catch (error) {
            loadOne(id).catch(() => {})
            throw error
        }
    }

    const archive = (id: number) => leave('project/archived', id)
    const remove = (id: number) => leave('project/remove', id)
    const exit = (id: number) => leave('project/exit', id)

    /** 置顶 / 取消置顶 */
    async function top(id: number): Promise<void> {
        const {data} = await post<Project>('project/top', {project_id: id})
        save(data)
    }

    /**
     * 保存拖动后的顺序（置顶项目不参与），先本地生效，失败时还原
     */
    async function sort(ids: number[]): Promise<string> {
        const backup = projects.value.map(({id, sort}) => ({id, sort}))
        ids.forEach((id, index) => {
            const item = projects.value.find(project => project.id === id)
            if (item) {
                item.sort = index
            }
        })
        try {
            const {msg} = await post('project/user/sort', {list: ids}, {spinner: 2000})
            persist()
            return msg
        } catch (error) {
            backup.forEach(({id, sort}) => {
                const item = projects.value.find(project => project.id === id)
                if (item) {
                    item.sort = sort
                }
            })
            throw error
        }
    }

    async function restore(): Promise<void> {
        projects.value = await idbGet('cacheProjects') ?? []
        total.value = projects.value.length
    }

    return {projects, total, loading, pageLoading, find, save, forget, load, loadOne, archive, remove, exit, top, sort, restore}
})

onCacheRead(() => useProjectStore().restore(), 'task')
onBasicData(() => useProjectStore().load())
onSocket('project', ({action, data}) => {
    const store = useProjectStore()
    switch (action) {
        case 'add':
        case 'update':
        case 'recovery':
            store.save(data)
            break
        case 'detail':
            store.loadOne(Number(data.id)).catch(error => console.warn('[project]', error))
            useTaskStore().loadForProject(Number(data.id)).catch(error => console.warn('[project]', error))
            break
        case 'sort':
            useTaskStore().loadForProject(Number(data.id)).catch(error => console.warn('[project]', error))
            break
        case 'delete':
        case 'archived':
            store.forget([Number(data.id)])
            break
    }
})
