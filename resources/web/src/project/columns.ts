/**
 * 项目的任务列表（看板的列）
 * - 存 IndexedDB 的 cacheColumns（与旧版同一个键）
 * - project/column/lists 整体替换该项目的列表；只有一个列表、还没选过版面的项目默认用表格版面
 * - 写入和删除同步到其他窗口（Electron，见 app/window-sync.ts）
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {get} from '@/api/client'
import {onCacheRead} from '@/app/cache'
import {putRecords, removeRecords, windowSync} from '@/app/window-sync'
import {onSocket} from '@/realtime/socket'
import {idbGet, idbSaveLater} from '@/storage/idb'
import {useTaskStore} from '@/task/store'
import {useUserStore} from '@/user/store'
import {useProjectParameterStore} from './parameters'
import {useProjectStore} from './store'

export interface ProjectColumn {
    id: number
    project_id: number
    name: string
    color?: string | null
    sort?: number
    [key: string]: unknown
}

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheColumns: ProjectColumn[]
    }
}

declare module '@/realtime/socket' {
    interface SocketMessages {
        projectColumn: {action: 'add' | 'update' | 'recovery' | 'delete', data: ProjectColumn}
    }
}

export const useColumnStore = defineStore('projectColumn', () => {
    const columns = ref<ProjectColumn[]>([])

    function persist() {
        idbSaveLater('cacheColumns', columns.value, 600)
    }

    const remote = windowSync('projectColumn', {
        put(list: ProjectColumn[]) {
            putRecords(columns, list)
            persist()
        },
        remove(ids: number[]) {
            removeRecords(columns, ids)
            persist()
        },
    })

    function ofProject(projectId: number): ProjectColumn[] {
        return columns.value.filter(column => column.project_id === projectId)
    }

    function save(data: ProjectColumn | ProjectColumn[]) {
        const changed: ProjectColumn[] = []
        for (const item of Array.isArray(data) ? data : [data]) {
            const id = Number(item.id)
            const index = columns.value.findIndex(column => column.id === id)
            if (index > -1) {
                columns.value[index] = {...columns.value[index], ...item, id}
            } else {
                columns.value.push({...item, id})
            }
            changed.push(columns.value.find(column => column.id === id)!)
        }
        persist()
        remote.put(changed)
    }

    /** 删掉列表和列表里的任务，再刷新项目统计 */
    function forget(ids: number[]) {
        const removed = columns.value.filter(column => ids.includes(column.id))
        if (removed.length === 0) {
            return
        }
        const tasks = useTaskStore()
        removed.forEach(column => tasks.forgetColumn(column.id))
        columns.value = columns.value.filter(column => !ids.includes(column.id))
        persist()
        remote.remove(removed.map(({id}) => id))
        new Set(removed.map(column => column.project_id)).forEach(id => {
            useProjectStore().loadOne(id).catch(error => console.warn('[column]', error))
        })
    }

    /** 某个项目的列表全部从本地删掉（项目被删除 / 归档 / 退出） */
    function forgetProject(projectId: number) {
        const ids = ofProject(projectId).map(({id}) => id)
        if (ids.length > 0) {
            columns.value = columns.value.filter(column => column.project_id !== projectId)
            persist()
            remote.remove(ids)
        }
    }

    async function load(projectId: number): Promise<ProjectColumn[]> {
        if (!useUserStore().userId) {
            columns.value = []
            return []
        }
        const project = useProjectStore()
        project.pageLoading++
        let list: ProjectColumn[]
        try {
            list = (await get<{data: ProjectColumn[]}>('project/column/lists', {project_id: projectId})).data.data
        } finally {
            project.pageLoading--
        }
        columns.value = columns.value.filter(column => column.project_id !== projectId)
        save(list)
        if (list.length === 1) {
            const parameters = useProjectParameterStore()
            if (!parameters.get(projectId).menuInit) {
                parameters.set(projectId, {menuInit: true, menuType: 'table'})
            }
        }
        return list
    }

    async function remove(id: number): Promise<string> {
        const {msg} = await get('project/column/remove', {column_id: id})
        forget([id])
        return msg
    }

    async function restore(): Promise<void> {
        columns.value = await idbGet('cacheColumns') ?? []
    }

    return {columns, ofProject, save, forget, forgetProject, load, remove, restore}
})

onCacheRead(() => useColumnStore().restore(), 'task')
onSocket('projectColumn', ({action, data}) => {
    const store = useColumnStore()
    switch (action) {
        case 'add':
        case 'update':
        case 'recovery':
            store.save(data)
            break
        case 'delete':
            store.forget([Number(data.id)])
            break
    }
})
