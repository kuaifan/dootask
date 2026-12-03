/**
 * 任务的工作流状态（project/task/flow）：当前状态和能转到的状态
 * - 按「任务 + 目标项目」缓存在内存，打开状态菜单时先显示缓存再刷新；目标项目为 0 时按任务所在项目
 * - 拉到的状态改过名称 / 颜色时，同步本地用着这个状态的任务
 */
import {reactive} from 'vue'
import {get} from '@/api/client'
import {useTaskStore} from './store'

export interface FlowItem {
    id: number
    name: string
    /** start 未开始、progress 进行中、test 待测试、end 已完成 */
    status: string
    color?: string | null
    /** 能转到的状态 ID */
    turns: number[]
}

export interface TaskFlow {
    task_id: number
    /** 当前状态（任务还没有状态时服务端按完成与否给一个开始 / 结束状态），没有工作流为 0 */
    flow_item_id: number
    /** 这个工作流的全部状态 */
    items: FlowItem[]
}

const flows = reactive(new Map<string, TaskFlow>())

const keyOf = (taskId: number, projectId: number) => `${taskId}:${projectId}`

export function cachedFlow(taskId: number, projectId = 0): TaskFlow | undefined {
    return flows.get(keyOf(taskId, projectId))
}

export async function loadFlow(taskId: number, projectId = 0): Promise<TaskFlow> {
    const {data} = await get<{task_id: number, flow_item_id: number, turns: FlowItem[]}>('project/task/flow', {task_id: taskId, project_id: projectId})
    const flow: TaskFlow = {task_id: data.task_id, flow_item_id: data.flow_item_id, items: data.turns ?? []}
    flows.set(keyOf(taskId, projectId), flow)
    syncFlowNames(flow.items)
    return flow
}

/** 当前状态能转到的状态；没有工作流为 [] */
export function flowTurns(flow: TaskFlow | undefined): FlowItem[] {
    const current = flow?.items.find(item => item.id === flow.flow_item_id)
    return current ? flow!.items.filter(item => current.turns.includes(item.id)) : []
}

function syncFlowNames(items: FlowItem[]) {
    const store = useTaskStore()
    const patches = store.tasks.flatMap(task => {
        const item = task.flow_item_id ? items.find(flow => flow.id === task.flow_item_id) : undefined
        if (!item || (task.flow_item_name === item.name && task.flow_item_status === item.status && (task.flow_item_color ?? '') === (item.color ?? ''))) {
            return []
        }
        return [{id: task.id, flow_item_name: item.name, flow_item_status: item.status, flow_item_color: item.color ?? ''}]
    })
    if (patches.length > 0) {
        store.save(patches)
    }
}
