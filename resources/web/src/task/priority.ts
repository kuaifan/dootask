/**
 * 任务优先级（系统设置里配置，新建任务、优先级选择器、列表颜色用）
 * 基础数据拉取后延迟 1 秒拉，不和首屏数据抢
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {get} from '@/api/client'
import {onBasicData} from '@/app/basic-data'

export interface TaskPriority {
    priority: number
    name: string
    color: string
    /** 默认工期（天），0 不限 */
    days: number
    is_default: number
}

const LOAD_DELAY = 1000

export const useTaskPriorityStore = defineStore('taskPriority', () => {
    const list = ref<TaskPriority[]>([])
    /** 新建任务默认选中的优先级 */
    const defaultItem = computed(() => list.value.find(item => item.is_default === 1) ?? list.value[0])

    async function load(): Promise<void> {
        const {data} = await get<TaskPriority[]>('system/priority')
        list.value = Array.isArray(data) ? data : []
    }

    return {list, defaultItem, load}
})

let timer: ReturnType<typeof setTimeout> | undefined
onBasicData(() => {
    clearTimeout(timer)
    timer = setTimeout(() => useTaskPriorityStore().load().catch(error => console.warn('[priority]', error)), LOAD_DELAY)
})
