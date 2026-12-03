/**
 * 项目页的显示偏好（每个项目各存一份）：版面（看板 / 表格 / 甘特）、群聊面板、是否显示已完成任务、
 * 表格显示哪些分组及各分组是否展开
 * 存 IndexedDB 的 cacheProjectParameter（与旧版同一个键）；修改同步到其他窗口（Electron，见 app/window-sync.ts）
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {onCacheRead} from '@/app/cache'
import {putRecords, windowSync} from '@/app/window-sync'
import {idbGet, idbSaveLater} from '@/storage/idb'
import type {TableGroupExpandKey, TableGroupKey} from './panel/table-groups'

export type ProjectMenuType = 'column' | 'table' | 'gantt'

export interface ProjectParameter extends Record<TableGroupExpandKey, boolean> {
    project_id: number
    /** 已选过版面（只有一个列表的项目首次打开时自动切到表格） */
    menuInit: boolean
    menuType: ProjectMenuType
    /** 右侧项目群聊面板 */
    chat: boolean
    /** 显示已完成任务 */
    completedTask: boolean
    /** 表格显示的分组，空为默认分组 */
    tableGroups: TableGroupKey[]
}

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheProjectParameter: ProjectParameter[]
    }
}

export type ProjectParameterPatch = Partial<Omit<ProjectParameter, 'project_id'>>

/** 布尔类的偏好，可以直接切换 */
export type ProjectParameterSwitch = {[K in keyof ProjectParameter]: ProjectParameter[K] extends boolean ? K : never}[keyof ProjectParameter]

export function defaultParameter(projectId: number): ProjectParameter {
    return {
        project_id: projectId,
        menuInit: false,
        menuType: 'column',
        chat: false,
        showMy: true,
        showHelp: true,
        showUndone: true,
        showCompleted: false,
        showDueThisWeek: false,
        showDueNextWeek: false,
        showPlannedThisWeek: false,
        showPlannedNextWeek: false,
        showOverdue: false,
        showUnscheduled: false,
        completedTask: false,
        tableGroups: [],
    }
}

export const useProjectParameterStore = defineStore('projectParameter', () => {
    const list = ref<ProjectParameter[]>([])

    const persist = () => idbSaveLater('cacheProjectParameter', list.value)

    const remote = windowSync('projectParameter', {
        put(item: ProjectParameter) {
            putRecords(list, [item], ({project_id: id}) => id)
            persist()
        },
    })

    function get(projectId: number): ProjectParameter {
        return {...defaultParameter(projectId), ...list.value.find(item => item.project_id === projectId)}
    }

    function set(projectId: number, patch: ProjectParameterPatch) {
        const next = {...get(projectId), ...patch}
        putRecords(list, [next], ({project_id: id}) => id)
        persist()
        remote.put(next)
    }

    function toggle(projectId: number, key: ProjectParameterSwitch) {
        set(projectId, {[key]: !get(projectId)[key]})
    }

    async function restore(): Promise<void> {
        list.value = await idbGet('cacheProjectParameter') ?? []
    }

    return {list, get, set, toggle, restore}
})

onCacheRead(() => useProjectParameterStore().restore())
