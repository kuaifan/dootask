/**
 * App 原生 AI 回复里带操作的结果卡片（见 bridge.md「AI 会话」）：汇报草稿、定时事项提议、跟进、项目风险、已记住
 * - nativeActionCard 把卡片数据转成原生显示用的字段；不认识的卡片为 null（按降级内容显示）
 * - runCardAction 做卡片上的操作，做完再把结果写回卡片（submit）；卡片新状态随消息推送回来
 * - 动作与网页卡片共用 ai/cards 里的函数
 */
import {loadPostpone, loadUnowned, postRemind, taskDialogId} from '@/ai/cards/followup'
import {reportDraftOf, storeReportDraft} from '@/ai/cards/report-draft'
import type {CardState, FollowupData, MemorySavedData, ProjectRiskData, ReportDraftData, RoutineProposalData} from '@/ai/cards/types'
import {deleteMemory} from '@/ai/memory'
import {saveProactiveCustom, scheduleText} from '@/ai/proactive'
import type {CardPart} from '@/ai/protocol'
import {openDialog} from '@/dialog/open'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {updateTask} from '@/task/actions'
import {useTaskStore} from '@/task/store'
import {timesConfirm} from '@/task/times'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import {invalidParams} from './dialog-session'
import {shellOpenLayer} from './shell'

/** 卡片里的时间只到分钟 */
const minute = (time: string | null | undefined) => String(time ?? '').slice(0, 16)

const names = (users: readonly {nickname: string}[] | undefined) => (users ?? []).map(user => user.nickname).join(', ')

/** 跟进卡、风险卡共有的任务信息；remind 为「提醒」的默认文字 */
function cardTask(data: FollowupData | ProjectRiskData) {
    return {taskId: data.task_id ?? 0, name: data.name ?? '', end: minute(data.end_at), owners: names(data.owners), lastActive: data.last_active ?? '', remind: data.remind ?? ''}
}

export type NativeActionCard
    = | {card: 'report', name: string, done: number, unfinished: number, receivers: string, status: string, canAct: boolean}
        | {card: 'routine', name: string, when: string, prompt: string, ready: boolean, status: string, canAct: boolean}
        | ({card: 'followup', project: string, overdue: boolean, status: string, delayedTo: string, canAct: boolean} & ReturnType<typeof cardTask>)
        | ({card: 'risk', kind: string, status: string, by: string, delayedTo: string, canAct: boolean} & ReturnType<typeof cardTask>)
        | {card: 'memory', content: string, forgotten: boolean, canAct: boolean}

export function nativeActionCard(part: Record<string, unknown>, canAct: boolean): NativeActionCard | null {
    const data = (part.data && typeof part.data === 'object' ? part.data : {}) as Record<string, unknown>
    const state = (part.state ?? {}) as CardState
    const status = state.status || ''
    switch (part.card) {
        case 'report_draft': {
            const report = data as ReportDraftData
            return {card: 'report', name: report.title ?? '', done: report.counts?.done ?? 0, unfinished: report.counts?.unfinished ?? 0, receivers: names(report.receivers), status, canAct}
        }
        case 'routine_proposal': {
            const routine = data as RoutineProposalData
            return {card: 'routine', name: routine.title ?? '', when: routine.schedule ? scheduleText(routine.schedule) : '', prompt: routine.prompt ?? '', ready: !!routine.schedule, status, canAct}
        }
        case 'followup': {
            const followup = data as FollowupData
            return {card: 'followup', ...cardTask(followup), project: followup.project ?? '', overdue: !!followup.overdue, status, delayedTo: minute(state.end_at), canAct}
        }
        case 'project_risk': {
            const risk = data as ProjectRiskData
            const by = state.by ? useUserBasicStore().request(state.by)?.nickname ?? '' : ''
            return {card: 'risk', ...cardTask(risk), kind: risk.kind ?? 'idle', status, by, delayedTo: minute(state.end_at), canAct}
        }
        case 'memory_saved':
            return {card: 'memory', content: (data as MemorySavedData).content ?? '', forgotten: status === 'forgotten', canAct}
        default:
            return null
    }
}

type Submit = (action: string, params?: Record<string, unknown>) => Promise<unknown>

/** 每种卡片能做的操作 */
const ACTIONS: Record<string, string[]> = {
    report_draft: ['submit', 'edit', 'view'],
    routine_proposal: ['create'],
    followup: ['remind', 'delay', 'ignore', 'locate'],
    project_risk: ['remind', 'delay', 'claim', 'locate'],
    memory_saved: ['forget'],
}
/** 只看结果、卡片已处理后仍能做的操作 */
const VIEWS = ['edit', 'view', 'locate']

/**
 * 卡片上的操作；返回 {msg} 为成功提示（可空），{confirm} 为改时间前要原生确认（确认后带 confirmed 再调一次）
 * @param params remind: text 改过的提醒文字；delay: confirmed
 */
export async function runCardAction(part: CardPart | null, action: string, params: {text?: unknown, confirmed?: unknown}, submit: Submit): Promise<{msg?: string, confirm?: {title: string, content: string}}> {
    const state = (part?.state ?? {}) as CardState
    if (!part || !ACTIONS[String(part.card)]?.includes(action) || (state.status && !VIEWS.includes(action))) {
        invalidParams()
    }
    const data = (part.data ?? {}) as Record<string, unknown>
    const prefix = part.card === 'project_risk' ? 'risk' : 'followup'
    const taskId = Number(data.task_id) || 0
    switch (action) {
        case 'submit': {
            const {id, msg} = await storeReportDraft(data as ReportDraftData)
            await submit('report_submit', {report_id: id})
            return {msg}
        }
        case 'edit':
            await shellOpenLayer(() => runCommand('report.draft', reportDraftOf(data as ReportDraftData)))
            return {}
        case 'view':
            await shellOpenLayer(() => runCommand('report.open', 'my'))
            return {}
        case 'create': {
            const routine = data as RoutineProposalData
            if (!routine.schedule) {
                invalidParams()
            }
            const item = await saveProactiveCustom({title: routine.title ?? '', prompt: routine.prompt ?? '', schedule: routine.schedule, enabled: true})
            await submit('routine_create', {trigger_id: item.id})
            return {msg: $L('创建成功')}
        }
        case 'remind': {
            const text = String(params.text ?? '').trim()
            if (!text) {
                invalidParams()
            }
            await submit(`${prefix}_remind`, {msg_id: await postRemind(taskId, text, (data as FollowupData).owners ?? [])})
            return {msg: prefix === 'risk' ? $L('已发送') : $L('已提醒')}
        }
        case 'delay': {
            const {task, times} = await loadPostpone(taskId)
            if (!times) {
                invalidParams()
            }
            const confirm = params.confirmed ? null : timesConfirm(useTaskStore().tasks, task.id, times)
            if (confirm) {
                return {confirm}
            }
            await updateTask({task_id: task.id, times}, {confirmed: true})
            await submit(`${prefix}_delay`)
            return {msg: $L('已延期到 (*)', minute(times[1]))}
        }
        case 'claim': {
            const task = await loadUnowned(taskId)
            if (!task) {
                throw new Error($L('任务已被领取'))
            }
            await updateTask({task_id: task.id, owner: [useUserStore().userId]})
            await submit('risk_claim')
            return {msg: $L('已指派给你')}
        }
        case 'ignore':
            await submit('followup_ignore')
            return {}
        case 'locate':
            if (!state.msg_id) {
                invalidParams()
            }
            await openDialog(await taskDialogId(taskId), state.msg_id)
            return {}
        case 'forget': {
            const id = Number(data.id) || 0
            if (!id) {
                invalidParams()
            }
            await deleteMemory(id)
            await submit('memory_forget')
            return {}
        }
        default:
            return invalidParams()
    }
}
