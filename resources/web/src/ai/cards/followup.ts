/**
 * 跟进卡、风险卡的任务操作（网页卡片与 App 原生卡片共用）：延期一天后的时间、「提醒 TA」发到任务讨论区、指派给我前的检查
 */
import {postText} from '@/dialog/sending'
import {composeToHtml} from '@/shared-webview/compose'
import {ensureTaskDialog} from '@/task/actions'
import {useTaskStore} from '@/task/store'
import type {Task} from '@/task/types'
import {dayjs} from '@/utils/dayjs'

const TIME_FORMAT = 'YYYY-MM-DD HH:mm:ss'

/** 截止往后挪一天，开始不变（没有开始时间时用原截止） */
export function postponedTimes(task: {start_at?: string | null, end_at?: string | null}): [string, string] | null {
    if (!task.end_at) {
        return null
    }
    return [dayjs(task.start_at || task.end_at).format(TIME_FORMAT), dayjs(task.end_at).add(1, 'day').format(TIME_FORMAT)]
}

/** 文字里的「@负责人」转成提及（被删掉的就不提及） */
export function remindHtml(text: string, owners: readonly {userid: number, nickname: string}[]): string {
    return composeToHtml(text, owners.map(owner => ({char: '@' as const, id: owner.userid, name: owner.nickname})))
}

/** 任务讨论区的会话 id（没有时建一个） */
export async function taskDialogId(taskId: number): Promise<number> {
    return ensureTaskDialog(await useTaskStore().loadOne(taskId))
}

/** 以我的名义把提醒发到任务讨论区（@负责人），返回发出的消息 id */
export async function postRemind(taskId: number, text: string, owners: readonly {userid: number, nickname: string}[]): Promise<number> {
    const dialogId = await taskDialogId(taskId)
    const msg = await postText({dialogId, text: remindHtml(text, owners), md: false, silence: false})
    return msg.id
}

/** 取最新的任务和延期一天后的时间（没有截止时间时 times 为 null） */
export async function loadPostpone(taskId: number): Promise<{task: Task, times: [string, string] | null}> {
    const task = await useTaskStore().loadOne(taskId)
    return {task, times: postponedTimes(task)}
}

/** 取最新的任务，已有负责人（被领取）时为 null */
export async function loadUnowned(taskId: number): Promise<Task | null> {
    const task = await useTaskStore().loadOne(taskId)
    return (task.task_user ?? []).some(item => item.owner === 1) ? null : task
}
