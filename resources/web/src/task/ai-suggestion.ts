/**
 * AI 在任务消息里给的建议按钮：采纳 / 忽略（task.aiSuggestion 命令，所有窗口都登记）
 * - 链接：dootask://ai-apply|ai-dismiss/{type}/{task_id}/{msg_id}?userid=&related=（由 Markdown 的 :::ai-action::: 生成）
 * - type：description 描述、subtasks 子任务、assignee 负责人（带 userid）、similar 相似任务（带 related）
 * - 先让后端标记并更新消息里按钮的状态（返回的消息存回本地），采纳的再执行对应修改：
 *   描述换成建议内容；子任务逐个新建（单个失败不影响后面）；负责人追加到现有负责人；相似任务后端已关联
 */
import {onScopeDispose} from 'vue'
import {ApiError, post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {useMessageStore} from '@/dialog/messages'
import type {DialogMessage} from '@/dialog/types'
import {$L} from '@/i18n'
import {registerCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import {renderMarkdown} from '@/ui/markdown/render'
import {toast} from '@/ui/toast'
import {addSubTask, updateTask} from './actions'
import {useTaskStore} from './store'

const LINK = /^dootask:\/\/ai-(apply|dismiss)\/(\w+)\/(\d+)\/(\d+)(?:\?(.*))?$/

export interface AiSuggestion {
    action: 'apply' | 'dismiss'
    task_id: number
    msg_id: number
    type: string
    userid?: number
    related?: number
}

interface SuggestionResult {
    type: string
    task_id: number
    result: {content?: unknown}
    msg?: DialogMessage | null
}

/** 解析建议链接，不是建议链接时返回 null */
export function parseAiSuggestion(href: string): AiSuggestion | null {
    const match = LINK.exec(href)
    if (!match) {
        return null
    }
    const [, action, type, taskId, msgId, query] = match
    const params = new URLSearchParams(query ?? '')
    const suggestion: AiSuggestion = {action: action as AiSuggestion['action'], task_id: Number(taskId), msg_id: Number(msgId), type: type!}
    const userid = Number(params.get('userid'))
    const related = Number(params.get('related'))
    if (type === 'assignee' && userid > 0) {
        suggestion.userid = userid
    }
    if (type === 'similar' && related > 0) {
        suggestion.related = related
    }
    return suggestion
}

/** 采纳 / 忽略，返回成功提示；执行失败时抛出 Error（已翻译） */
export async function runAiSuggestion({action, ...params}: AiSuggestion): Promise<string> {
    const {data} = await post<SuggestionResult>(`project/task/ai_${action}`, params, {spinner: 600})
    if (data.msg) {
        useMessageStore().save(data.msg)
    }
    if (action === 'dismiss') {
        return $L('已忽略')
    }
    await applyByType(data, params.userid)
    return $L('应用成功')
}

async function applyByType({type, task_id: taskId, result}: SuggestionResult, userid?: number) {
    switch (type) {
        case 'description':
            await updateTask({task_id: taskId, content: renderMarkdown(String(result.content ?? ''))})
            return
        case 'subtasks':
            await createSubtasks(taskId, Array.isArray(result.content) ? result.content : [])
            return
        case 'assignee': {
            if (!userid) {
                throw new Error($L('请选择负责人'))
            }
            const owners = useTaskStore().find(taskId)?.task_user?.filter(user => user.owner === 1).map(user => user.userid) ?? []
            await updateTask({task_id: taskId, owner: [...new Set([...owners, userid])]})
            return
        }
        case 'similar':
            return
        default:
            throw new Error($L('未知的建议类型'))
    }
}

async function createSubtasks(taskId: number, names: unknown[]) {
    const list = names.filter((name): name is string => typeof name === 'string' && !!name.trim())
    if (list.length === 0) {
        throw new Error($L('没有有效的子任务'))
    }
    for (const name of list) {
        await addSubTask(taskId, name.trim()).catch(error => console.warn('[aiSuggestion] add subtask', name, error))
    }
}

/** 根组件里调用：登记 task.aiSuggestion 命令 */
export function useAiSuggestionCommand(): void {
    onScopeDispose(registerCommand('task.aiSuggestion', href => {
        const suggestion = parseAiSuggestion(href)
        if (!suggestion) {
            return false
        }
        runAiSuggestion(suggestion).then(msg => toast.success(msg), error => {
            if (error instanceof ApiError || !(error instanceof Error)) {
                alertApiError(error)
            } else {
                void dialog.error(error.message)
            }
        })
    }))
}
