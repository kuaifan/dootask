/**
 * 任务详情的附属数据：详细描述、附件、关联任务、AI 员工、关联任务的刷新信号（只存内存，打开详情时拉）
 * - 描述的写入同步到其他窗口（Electron，见 app/window-sync.ts）
 */
import {defineStore} from 'pinia'
import {reactive, ref} from 'vue'
import {get} from '@/api/client'
import {putRecords, windowSync} from '@/app/window-sync'
import type {TaskEmployeeDetail} from './detail/ai-employee'
import {fetchRelatedTasks, type RelatedTask} from './related'
import {useTaskStore} from './store'
import type {TaskContent, TaskFile} from './types'

/** 描述超过这么久没拉回来才显示加载中 */
const CONTENT_SPINNER_DELAY = 1200

export const useTaskDetailStore = defineStore('taskDetail', () => {
    const contents = ref<TaskContent[]>([])
    const files = ref<TaskFile[]>([])
    /** 正在拉描述（超过 1.2 秒才算）的任务 */
    const contentLoading = reactive(new Set<number>())
    /** 关联任务有变化（推送）：任务 ID → 次数，详情页监听后重新拉关联列表 */
    const relationVersion = reactive(new Map<number, number>())
    /** 关联任务缓存（按任务 ID），二次打开直接展示并静默刷新 */
    const relatedMap = reactive(new Map<number, RelatedTask[]>())
    /** AI 员工指派与可选项缓存（按任务 ID），二次打开直接展示并静默刷新 */
    const employeeMap = reactive(new Map<number, TaskEmployeeDetail>())
    const relatedSeq = new Map<number, number>()

    const remote = windowSync('taskDetail', {
        putContent(item: TaskContent) {
            putRecords(contents, [item], ({task_id: id}) => id)
        },
    })

    function content(taskId: number): TaskContent | undefined {
        return contents.value.find(item => item.task_id === taskId)
    }

    function saveContent(data: TaskContent) {
        const item = {...content(data.task_id), ...data}
        putRecords(contents, [item], ({task_id: id}) => id)
        remote.putContent(item)
    }

    async function loadContent(taskId: number): Promise<void> {
        const slow = setTimeout(() => contentLoading.add(taskId), CONTENT_SPINNER_DELAY)
        try {
            const {data} = await get<TaskContent | Record<string, never>>('project/task/content', {task_id: taskId})
            saveContent({...data, task_id: taskId})
        } finally {
            clearTimeout(slow)
            contentLoading.delete(taskId)
        }
    }

    function taskFiles(taskId: number): TaskFile[] {
        return files.value.filter(file => file.task_id === taskId)
    }

    /** 拉附件列表（整体替换这个任务的附件），同时更新任务上的附件数 */
    async function loadFiles(taskId: number): Promise<void> {
        const {data} = await get<TaskFile[]>('project/task/files', {task_id: taskId})
        files.value = [...files.value.filter(file => file.task_id !== taskId), ...data]
        useTaskStore().save({id: taskId, file_num: data.length})
    }

    function forgetFiles(ids: number[]) {
        files.value = files.value.filter(file => !ids.includes(file.id))
    }

    function relationChanged(taskId: number) {
        relationVersion.set(taskId, (relationVersion.get(taskId) ?? 0) + 1)
    }

    function relatedTasks(taskId: number): RelatedTask[] {
        return relatedMap.get(taskId) ?? []
    }

    async function loadRelated(taskId: number): Promise<RelatedTask[]> {
        const seq = (relatedSeq.get(taskId) ?? 0) + 1
        relatedSeq.set(taskId, seq)
        const list = await fetchRelatedTasks(taskId)
        if (relatedSeq.get(taskId) === seq) {
            relatedMap.set(taskId, list)
        }
        return list
    }

    function employee(taskId: number): TaskEmployeeDetail | undefined {
        return employeeMap.get(taskId)
    }

    function saveEmployee(taskId: number, detail: TaskEmployeeDetail) {
        employeeMap.set(taskId, detail)
    }

    return {
        contents, files, contentLoading, relationVersion, relatedMap, employeeMap,
        content, saveContent, loadContent, taskFiles, loadFiles, forgetFiles,
        relationChanged, relatedTasks, loadRelated, employee, saveEmployee,
    }
})
