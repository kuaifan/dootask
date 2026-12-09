/**
 * 表格分组取任务的输入（表格版面、分组下拉的数量共用）：项目任务、我、显示已完成、刚完成的任务、筛选搜索、当前时间、排序
 * 须在项目面板内调用（注入 PROJECT_PANEL）
 */
import {computed, inject, type ComputedRef} from 'vue'
import {useTaskStore} from '@/task/store'
import {useUserStore} from '@/user/store'
import {useProjectFieldStore} from '../fields/store'
import {PROJECT_PANEL} from './context'
import type {TableGroupInput, TableSort} from './table-groups'

const DEFAULT_SORT: TableSort = {field: 'end_at', type: 'desc'}

export function useTableGroupInput(sort: () => TableSort = () => DEFAULT_SORT): ComputedRef<TableGroupInput> {
    const panel = inject(PROJECT_PANEL)!
    const taskStore = useTaskStore()
    const fieldStore = useProjectFieldStore()
    const user = useUserStore()
    return computed(() => ({
        tasks: panel.tasks.value,
        userId: user.userId,
        completedTask: panel.parameter.value.completedTask,
        completeTemps: taskStore.completeTemps,
        matches: panel.matches,
        now: taskStore.now,
        sort: sort(),
        customFields: fieldStore.tableFields(panel.project.value.id),
    }))
}
