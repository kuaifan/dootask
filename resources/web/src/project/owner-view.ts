/**
 * 部门负责人视角：部门负责人可以只读查看所管部门成员参与的项目和任务
 * - 系统设置 department_owner_project_view=open 且我有可管理的部门时可用
 * - 选中的部门、是否开启存 IndexedDB（cacheDepartmentOwnerIds / departmentOwnerProjectViewEnabled，与旧版同键）
 * - 开启时项目、任务的只读接口自动带 department_owner_ids（见 app/api-setup.ts）
 * - 切换开关或部门范围后清掉项目、任务的增量记录并整体重拉项目；scope 加一，项目页据此重拉当前项目或跳走
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {resetIncremental} from '@/api/incremental'
import {onCacheRead} from '@/app/cache'
import {idbGet, idbSet} from '@/storage/idb'
import {useSystemStore} from '@/system/settings'
import {useUserStore} from '@/user/store'
import {useProjectStore} from './store'

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheDepartmentOwnerIds: number[]
        departmentOwnerProjectViewEnabled: boolean
    }
}

/** 带负责人视角参数的只读接口 */
export const OWNER_VIEW_PATHS = new Set([
    'project/lists',
    'project/one',
    'project/column/lists',
    'project/task/lists',
    'project/task/one',
    'project/task/content',
    'project/task/content_history',
    'project/task/files',
    'project/task/fileinfo',
    'project/task/subdata',
    'project/task/related',
    'project/flow/list',
    'project/log/lists',
    'project/tag/list',
])

interface ManagedDepartment {
    id: number | string
    name?: string
    [key: string]: unknown
}

/** 只保留我还在管的部门（去重）；一个都不剩时视为全部可管理部门 */
export function normalizeOwnerIds(ids: readonly unknown[], managed: readonly number[]): number[] {
    const valid = new Set(managed)
    const kept = [...new Set(ids.map(Number).filter(id => valid.has(id)))]
    return kept.length > 0 ? kept : [...valid]
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
    return a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',')
}

export const useOwnerViewStore = defineStore('projectOwnerView', () => {
    const savedIds = ref<number[]>([])
    const savedEnabled = ref(false)
    /** 切换后正在重拉项目 */
    const refreshing = ref(false)
    /** 切换次数（项目页监听：重拉当前项目，当前项目不在新范围里时跳走） */
    const scope = ref(0)

    /** 我可管理的部门 */
    const departments = computed<ManagedDepartment[]>(() => {
        const list = useUserStore().info['managed_departments']
        return Array.isArray(list) ? list as ManagedDepartment[] : []
    })
    const managedIds = computed(() => [...new Set(departments.value.map(item => Number(item.id)).filter(id => id > 0))])

    /** 负责人视角可用（系统开启且我有可管理的部门） */
    const available = computed(() => useSystemStore().settings['department_owner_project_view'] === 'open' && managedIds.value.length > 0)
    /** 生效的部门范围 */
    const ids = computed(() => available.value ? normalizeOwnerIds(savedIds.value, managedIds.value) : [])
    /** 已开启 */
    const enabled = computed(() => available.value && savedEnabled.value && ids.value.length > 0)

    /** 请求参数（未开启时 undefined） */
    function query(): string | undefined {
        return enabled.value ? ids.value.join(',') : undefined
    }

    /** 改开关 / 部门范围；有变化时整体重拉项目 */
    async function update(options: {ids?: number[], enabled?: boolean}): Promise<void> {
        if (!available.value) {
            return
        }
        const nextIds = normalizeOwnerIds(options.ids ?? savedIds.value, managedIds.value)
        const nextEnabled = (options.enabled ?? savedEnabled.value) && nextIds.length > 0
        const before = {ids: ids.value, enabled: enabled.value}
        savedIds.value = nextIds
        savedEnabled.value = nextEnabled
        await Promise.all([idbSet('cacheDepartmentOwnerIds', nextIds), idbSet('departmentOwnerProjectViewEnabled', nextEnabled)])
        if (before.enabled === nextEnabled && (!nextEnabled || sameIds(before.ids, nextIds))) {
            return
        }
        resetIncremental('projects')
        resetIncremental('tasks')
        refreshing.value = true
        try {
            await useProjectStore().load({replace: true})
        } finally {
            refreshing.value = false
            scope.value++
        }
    }

    async function restore(): Promise<void> {
        const [cachedIds, cachedEnabled] = await Promise.all([idbGet('cacheDepartmentOwnerIds'), idbGet('departmentOwnerProjectViewEnabled')])
        savedIds.value = Array.isArray(cachedIds) ? cachedIds : []
        // 旧版只存了部门、没存开关时，有部门即视为开启
        savedEnabled.value = typeof cachedEnabled === 'boolean' ? cachedEnabled : savedIds.value.length > 0
    }

    return {departments, available, ids, enabled, refreshing, scope, query, update, restore}
})

onCacheRead(() => useOwnerViewStore().restore())
