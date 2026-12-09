/**
 * 批量预览卡里一行对应的建任务参数（网页卡片与 App 原生卡片共用）
 * - 说明转成段落（换行保留）；有截止时间时开始时间缺省为现在（服务器时间）
 */
import {serverNow} from '@/system/server-time'
import {escapeHtml} from '@/utils/html'
import type {BatchPreviewData} from './types'

export type BatchItem = NonNullable<BatchPreviewData['items']>[number]

export function batchTask(data: BatchPreviewData, item: BatchItem, name: string): Record<string, unknown> {
    const task: Record<string, unknown> = {project_id: data.project_id, column_id: data.column || '', name}
    if (item.content) {
        task.content = `<p>${escapeHtml(item.content).replace(/\n/g, '<br/>')}</p>`
    }
    if (item.owner?.length) {
        task.owner = item.owner
    }
    if (item.end_at) {
        task.times = [item.start_at || serverNow().format('YYYY-MM-DD HH:mm'), item.end_at]
    }
    if (item.custom_fields && typeof item.custom_fields === 'object' && Object.keys(item.custom_fields).length > 0) {
        task.custom_fields = item.custom_fields
    }
    return task
}
