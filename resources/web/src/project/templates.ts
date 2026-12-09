/**
 * 新建项目、新建任务用的预设
 * - 列表模板（system/column/template）：新建项目时选，一组预设的列表名
 * - 任务模板：项目关闭了模板共享时只取本项目的（template_list），否则取我能看到的全部（template_visible，当前项目的排前面）
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {get} from '@/api/client'
import {useProjectStore} from './store'

export interface ColumnTemplate {
    name: string
    columns: string[]
}

export interface TaskTemplate {
    id: number
    project_id: number
    name: string
    title?: string | null
    content?: string | null
    custom_fields?: Record<string, unknown> | null
    sort?: number
    is_default: number
    [key: string]: unknown
}

export const useProjectTemplateStore = defineStore('projectTemplate', () => {
    const columnTemplates = ref<ColumnTemplate[]>([])
    const taskTemplates = ref<TaskTemplate[]>([])

    async function loadColumnTemplates(): Promise<ColumnTemplate[]> {
        const {data} = await get<ColumnTemplate[]>('system/column/template')
        columnTemplates.value = Array.isArray(data) ? data : []
        return columnTemplates.value
    }

    async function loadTaskTemplates(projectId: number): Promise<TaskTemplate[]> {
        const project = useProjectStore().find(projectId)
        const {data} = project?.task_template_share === 'close'
            ? await get<TaskTemplate[]>('project/task/template_list', {project_id: projectId})
            : await get<TaskTemplate[]>('project/task/template_visible', {current_project_id: projectId})
        taskTemplates.value = Array.isArray(data) ? data : []
        return taskTemplates.value
    }

    return {columnTemplates, taskTemplates, loadColumnTemplates, loadTaskTemplates}
})
