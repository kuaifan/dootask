/**
 * 任务数据（项目页、仪表盘、日历、任务详情共用）
 * - 存 IndexedDB 的 cacheTasks（与旧版同一个键），首屏先显示缓存
 * - project/task/lists 增量拉取、自动翻页，每 30 页问一次是否继续；按项目、按主任务（子任务）或不限（仪表盘）拉
 * - 保存时拆工作流状态名称、归档状态带给子任务，按接口附带的刷新标记补拉主任务 / 项目 / 描述 / 子任务，
 *   并同步任务群聊的名称和群信息
 * - 写入和删除同步到其他窗口（Electron，见 app/window-sync.ts）
 * - 每分钟按服务器时间补算今日 / 超期标记；仪表盘角标随任务数据更新
 */
import {defineStore} from 'pinia'
import {computed, ref, watch} from 'vue'
import {get} from '@/api/client'
import {incremental, resetIncremental} from '@/api/incremental'
import {onBasicData} from '@/app/basic-data'
import {onCacheRead} from '@/app/cache'
import {putRecords, removeRecords, windowSync} from '@/app/window-sync'
import type {ProjectColumn} from '@/project/columns'
import {useColumnStore} from '@/project/columns'
import {useDialogStore} from '@/dialog/store'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {useProjectStore} from '@/project/store'
import {onSocket} from '@/realtime/socket'
import {useBadgeStore} from '@/shell/badges'
import {idbGet, idbSaveLater} from '@/storage/idb'
import {serverNow} from '@/system/server-time'
import {useUserStore} from '@/user/store'
import {useTaskDetailStore} from './detail'
import {classifyDashboard, dueFlags, normalizeFlow} from './rules'
import type {Task, TaskPatch, TaskUpdateMarking} from './types'

interface TaskPage {
    data: Task[]
    total: number
    current_page: number
    /** 本页最后一条的序号 */
    to: number
    next_page_url?: string | null
    deleted_id?: number[]
}

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheTasks: Task[]
    }
}

declare module '@/realtime/socket' {
    interface SocketMessages {
        projectTask: {
            action: 'add' | 'restore' | 'update' | 'archived' | 'recovery' | 'dialog' | 'upload' | 'filedelete' | 'delete' | 'relation'
            data: TaskPatch & {task_id?: number, new_column?: ProjectColumn}
        }
    }
}

/** 每拉这么多页问一次是否继续 */
const CONFIRM_PAGES = 30

function markingOf(patch: TaskPatch): TaskUpdateMarking {
    const marking = patch.update_marking
    return marking && typeof marking === 'object' && !Array.isArray(marking) ? marking as TaskUpdateMarking : {}
}

function warn(error: unknown) {
    console.warn('[task]', error)
}

export const useTaskStore = defineStore('task', () => {
    const tasks = ref<Task[]>([])
    /** 正在查看详情的任务：收到删除 / 归档时不从本地删，详情页继续显示 */
    const viewing = ref(0)
    /** 原生任务详情页正在订阅的任务 ID → 订阅计数：增量同步的 deleted_id（含归档任务）不将其从本地删掉 */
    const protectedCounts = new Map<number, number>()
    function protect(id: number): () => void {
        protectedCounts.set(id, (protectedCounts.get(id) ?? 0) + 1)
        let released = false
        return () => {
            if (released) {
                return
            }
            released = true
            const next = (protectedCounts.get(id) ?? 0) - 1
            if (next > 0) {
                protectedCounts.set(id, next)
            } else {
                protectedCounts.delete(id)
            }
        }
    }
    /** 刚勾完成、离开页面前仍留在原位置的任务 */
    const completeTemps = ref<number[]>([])
    /** 仪表盘任务正在拉取 */
    const dashboardLoading = ref(false)
    /** 服务器时间，每分钟走一次（今日 / 超期 / 仪表盘分组按它算） */
    const now = ref(serverNow())
    const oneLoading = new Map<number, Promise<Task>>()

    /** 仪表盘的超期 / 今日 / 待完成 / 待开始 */
    const dashboard = computed(() => classifyDashboard(tasks.value, completeTemps.value, now.value))

    function persist() {
        idbSaveLater('cacheTasks', tasks.value, 600)
    }

    const remote = windowSync('task', {
        put(list: Task[]) {
            putRecords(tasks, list)
            persist()
        },
        remove(ids: number[]) {
            removeRecords(tasks, ids)
            persist()
        },
    })

    /** 从本地删掉符合条件的任务，并同步给其他窗口 */
    function removeWhere(match: (task: Task) => boolean) {
        const ids = tasks.value.filter(match).map(task => task.id)
        if (ids.length > 0) {
            tasks.value = tasks.value.filter(task => !match(task))
            persist()
            remote.remove(ids)
        }
    }

    function find(id: number): Task | undefined {
        return tasks.value.find(task => task.id === id)
    }

    function save(data: TaskPatch | TaskPatch[]) {
        const list = Array.isArray(data) ? data : [data]
        if (list.length === 0) {
            return
        }
        const index = new Map(tasks.value.map((task, i) => [task.id, i]))
        const followUps: Array<() => void> = []
        const changed = new Set<number>()
        const apply = (patch: TaskPatch): Task => {
            const fields: TaskPatch = {...normalizeFlow(patch)}
            delete fields.update_marking
            const id = Number(fields.id)
            const at = index.get(id)
            changed.add(id)
            if (at !== undefined) {
                tasks.value[at] = {...tasks.value[at]!, ...fields, id}
                return tasks.value[at]
            }
            index.set(id, tasks.value.length)
            tasks.value.push({parent_id: 0, project_id: 0, column_id: 0, name: '', ...fields, id})
            return tasks.value[tasks.value.length - 1]!
        }
        let children: Map<number, number[]> | undefined
        const childrenOf = (id: number) => {
            if (!children) {
                children = new Map()
                for (const task of tasks.value) {
                    if (task.parent_id > 0) {
                        children.set(task.parent_id, [...children.get(task.parent_id) ?? [], task.id])
                    }
                }
            }
            return children.get(id) ?? []
        }
        for (const patch of list) {
            const task = apply(patch)
            const id = task.id
            if (patch.archived_at !== undefined) {
                childrenOf(id).forEach(child => apply({id: child, archived_at: patch.archived_at, archived_userid: patch.archived_userid}))
            }
            const marking = markingOf(patch)
            const parentId = task.parent_id
            if (parentId > 0) {
                // 整批存完再判断：主任务可能在同一批的后面
                followUps.push(() => {
                    if (marking.is_update_maintask || !index.has(parentId)) {
                        loadOne(parentId).catch(warn)
                    }
                })
            }
            if (marking.is_update_project) {
                followUps.push(() => useProjectStore().loadOne(task.project_id).catch(warn))
            }
            if (marking.is_update_content) {
                followUps.push(() => useTaskDetailStore().loadContent(id).catch(warn))
            }
            if (marking.is_update_subtask) {
                followUps.push(() => loadForParent(id).catch(warn))
            }
            useDialogStore().syncGroup('task', id, normalizeFlow(patch))
        }
        persist()
        remote.put([...changed].map(id => tasks.value[index.get(id)!]!))
        followUps.forEach(run => run())
    }

    /** 新建 / 恢复了任务：存任务（和顺带新建的列表），刷新主任务的子任务统计和项目统计 */
    function added({new_column: column, ...task}: TaskPatch & {new_column?: ProjectColumn}) {
        if (column) {
            useColumnStore().save(column)
        }
        save(task)
        if (task.parent_id) {
            loadSubData(task.parent_id).catch(warn)
        }
        if (task.project_id) {
            useProjectStore().loadOne(task.project_id).catch(warn)
        }
    }

    /** 从本地删掉任务和它的子任务，再刷新所在主任务和项目的统计；fromSync 时跳过原生详情页正在订阅的任务（避免归档任务被增量 deleted_id 清掉） */
    function forget(ids: number[], {fromSync = false} = {}) {
        const removing = new Set(ids.filter(id => id !== viewing.value && (!fromSync || !protectedCounts.has(id))))
        if (removing.size === 0) {
            return
        }
        const parents = new Set<number>()
        const projects = new Set<number>()
        for (const task of tasks.value) {
            if (removing.has(task.id) || removing.has(task.parent_id)) {
                projects.add(task.project_id)
                if (removing.has(task.id) && task.parent_id > 0 && !removing.has(task.parent_id)) {
                    parents.add(task.parent_id)
                }
            }
        }
        removeWhere(task => removing.has(task.id) || removing.has(task.parent_id))
        parents.forEach(id => loadOne(id).catch(warn))
        projects.forEach(id => id > 0 && useProjectStore().loadOne(id).catch(warn))
    }

    /** 某个项目的任务全部从本地删掉（项目被删除 / 归档 / 退出），不刷新项目 */
    function forgetProject(projectId: number) {
        removeWhere(task => task.project_id === projectId)
    }

    /** 某个列表的任务全部从本地删掉 */
    function forgetColumn(columnId: number) {
        removeWhere(task => task.column_id === columnId)
    }

    async function load(query: Record<string, unknown> = {}): Promise<void> {
        if (!useUserStore().userId) {
            tasks.value = []
            return
        }
        if (tasks.value.length === 0) {
            resetIncremental('tasks')
        }
        const sync = incremental('tasks', query, 'cacheTasks')
        const project = useProjectStore()
        for (let page = 1; ; page++) {
            if (query['project_id']) {
                project.pageLoading++
            }
            let data: TaskPage
            try {
                data = (await get<TaskPage>('project/task/lists', {...sync.query, page})).data
            } finally {
                if (query['project_id']) {
                    project.pageLoading--
                }
            }
            save(data.data)
            forget(sync.save(data), {fromSync: true})
            if (!data.next_page_url) {
                return
            }
            if (data.current_page % CONFIRM_PAGES === 0 && !await dialog.confirm({content: $L('数据已超过(*)条，是否继续加载？', data.to)})) {
                return
            }
        }
    }

    const loadForProject = (projectId: number) => load({project_id: projectId})

    /** 拉某个主任务的子任务 */
    const loadForParent = (parentId: number) => load({parent_id: parentId})

    /** 仪表盘任务（我负责和协助的未完成任务），已在拉时不重复拉 */
    async function loadDashboard(): Promise<void> {
        if (dashboardLoading.value) {
            return
        }
        dashboardLoading.value = true
        try {
            await load()
        } finally {
            dashboardLoading.value = false
        }
    }

    /** 拉一个任务；同一任务正在拉时等那一次。archived='all' 时归档的也能拉到 */
    function loadOne(id: number, query: {archived?: 'all'} = {}): Promise<Task> {
        const running = oneLoading.get(id)
        if (running) {
            return running
        }
        const promise = get<Task>('project/task/one', {task_id: id, ...query})
            .then(({data}) => {
                save(data)
                return find(id) ?? data
            })
            .finally(() => oneLoading.delete(id))
        oneLoading.set(id, promise)
        return promise
    }

    /** 刷新主任务的子任务统计（子任务数、完成数、进度） */
    async function loadSubData(id: number): Promise<void> {
        if (!find(id)) {
            return
        }
        const {data} = await get<Partial<Task>>('project/task/subdata', {task_id: id})
        save({...data, id})
    }

    /** 任务群聊收到 / 发出一条新消息 */
    function increaseMsgNum(dialogId: number) {
        const task = tasks.value.find(item => item.dialog_id === dialogId)
        if (task) {
            save({id: task.id, msg_num: (task.msg_num ?? 0) + 1})
        }
    }

    /** 时间走一分钟：补算今日 / 超期标记 */
    function tick() {
        now.value = serverNow()
        const patches = dueFlags(tasks.value, now.value)
        if (patches.length > 0) {
            save(patches)
        }
    }

    function keepCompleted(id: number) {
        if (!completeTemps.value.includes(id)) {
            completeTemps.value.push(id)
        }
    }

    /** 不传时清空（离开项目页、仪表盘时） */
    function releaseCompleted(id?: number) {
        completeTemps.value = id === undefined ? [] : completeTemps.value.filter(item => item !== id)
    }

    async function restore(): Promise<void> {
        tasks.value = await idbGet('cacheTasks') ?? []
    }

    // 仪表盘角标：逾期 → 今日 → 待办（不含刚完成暂留的）
    const badges = useBadgeStore()
    watch(() => dashboard.value.counts, ({overdue, today, todo}) => Object.assign(badges.dashboard, {overdue, today, todo}), {immediate: true})

    return {
        tasks, viewing, completeTemps, dashboardLoading, now, dashboard,
        find, save, added, forget, forgetProject, forgetColumn, protect,
        load, loadForProject, loadForParent, loadDashboard, loadOne, loadSubData,
        increaseMsgNum, tick, keepCompleted, releaseCompleted, restore,
    }
})

/** 下一次整分钟（最长 30 秒）补算今日 / 超期，跨天和到了截止时间时角标能及时变化 */
function scheduleTick() {
    const delay = Math.min(30, 60 - new Date().getSeconds()) * 1000
    setTimeout(() => {
        useTaskStore().tick()
        scheduleTick()
    }, delay)
}

let clockStarted = false
onCacheRead(async () => {
    await useTaskStore().restore()
    if (!clockStarted) {
        clockStarted = true
        scheduleTick()
    }
}, 'task')
onBasicData(() => useTaskStore().loadDashboard())
onSocket('projectTask', ({action, data}) => {
    const store = useTaskStore()
    const id = Number(data.id)
    switch (action) {
        case 'add':
        case 'restore':
            store.added(data)
            break
        case 'update':
        case 'archived':
        case 'recovery':
            store.save(data)
            break
        case 'dialog':
            store.save(data)
            if (data.dialog_id) {
                useDialogStore().loadOne(data.dialog_id).catch(warn)
            }
            break
        case 'upload':
            useTaskDetailStore().loadFiles(Number(data.task_id)).catch(warn)
            break
        case 'filedelete':
            useTaskDetailStore().forgetFiles([id])
            break
        case 'delete':
            store.forget([id])
            break
        case 'relation':
            useTaskDetailStore().relationChanged(id)
            break
    }
})
