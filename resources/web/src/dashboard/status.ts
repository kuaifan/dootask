/**
 * 任务工作流状态的显示：有工作流状态按状态（或自定义颜色）配色；没有时显示已完成 / 未完成（tone 为空）
 */
import {$L} from '@/i18n'
import {flowTone} from '@/task/flow-tone'
import type {Task} from '@/task/types'

export type StatusTask = Pick<Task, 'flow_item_name' | 'flow_item_status' | 'flow_item_color' | 'complete_at'>

export function taskStatus(task: StatusTask): {tone: string, label: string} {
    return {
        tone: task.flow_item_name ? flowTone(task.flow_item_status, task.flow_item_color) : task.complete_at ? flowTone('end') : '',
        label: task.flow_item_name || (task.complete_at ? $L('已完成') : $L('未完成')),
    }
}
