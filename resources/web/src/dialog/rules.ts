/**
 * 会话的计数、标签、合并规则（纯函数，会话列表、角标、会话窗口共用）
 */
import {isAiBotUser, isAiEmployeeUser, isAssistantUser} from '@/user/bot'
import {dayjs} from '@/utils/dayjs'
import type {Dialog, DialogPatch} from './types'

/** 未读数；withSilence 为假时免打扰会话的未读不算 */
export function dialogUnread(dialog: Dialog, withSilence: boolean): number {
    const unread = withSilence || !dialog.silence ? dialog.unread ?? 0 : 0
    return unread || dialog.mark_unread || 0
}

/** 导航角标用的数：免打扰会话只算 @ */
export function dialogNum(dialog: Dialog): number {
    const unread = dialog.silence ? 0 : dialog.unread ?? 0
    return unread || dialog.mention || dialog.mark_unread || 0
}

export interface DialogTag {
    type: 'success' | 'danger' | 'default'
    text: string
}

/** 项目群、任务群的状态标签（原文，显示时再翻译） */
export function dialogTags(dialog: Dialog): DialogTag[] {
    const info = dialog.group_info
    if (dialog.type !== 'group' || !['project', 'task'].includes(dialog.group_type ?? '') || !info) {
        return []
    }
    const tags: DialogTag[] = []
    if (dialog.group_type === 'task' && info.complete_at) {
        tags.push({type: 'success', text: '已完成'})
    }
    if (info.deleted_at) {
        tags.push({type: 'danger', text: '已删除'})
    } else if (info.archived_at) {
        tags.push({type: 'default', text: '已归档'})
    }
    return tags
}

/** 任务已完成的任务群 */
export function dialogCompleted(dialog: Dialog): boolean {
    return dialogTags(dialog).some(({type}) => type === 'success')
}

/** AI 机器人单聊（机器人邮箱为 ai-xxx@bot.system） */
export function isAiBotDialog(dialog: Dialog): boolean {
    return dialog.type === 'user' && isAiBotUser(dialog)
}

/** 和 AI 助手的私聊（浮窗的对话都在这里） */
export function isAssistantDialog(dialog: Dialog): boolean {
    return dialog.type === 'user' && isAssistantUser(dialog)
}

/** 和 AI 员工的私聊（在系统设置 → AI 员工管理，不走系统机器人资料接口） */
export function isAiEmployeeDialog(dialog: Dialog): boolean {
    return dialog.type === 'user' && isAiEmployeeUser(dialog)
}

/** 个人群以外的群不能设免打扰 */
export function silenceDisabled(dialog: Dialog): boolean {
    return dialog.type === 'group' && dialog.group_type !== 'user'
}

/** 毫秒时间戳，空为 0 */
const time = (value: string | null | undefined) => value ? dayjs(value).valueOf() || 0 : 0

const HIDE_DAYS = {complete_at: 5, deleted_at: 2, archived_at: 3} as const

/**
 * 会话列表里是否显示
 * - 一定显示：当前会话、置顶、有待办、有未读
 * - 不显示：没有名称或对方已删除、已隐藏、没有消息
 * - 任务完成 5 天、项目 / 任务删除 2 天、归档 3 天后隐藏（从最后消息和状态时间里较晚的算起）
 */
export function dialogVisible(dialog: Dialog, currentId: number, now = Date.now()): boolean {
    if ((dialog.id > 0 && dialog.id === currentId) || dialog.top_at || (dialog.todo_num ?? 0) > 0 || dialogNum(dialog) > 0) {
        return true
    }
    if (dialog.name === undefined || dialog.dialog_delete === 1 || dialog.hide || !dialog.last_at) {
        return false
    }
    const info = dialog.group_info
    if (dialog.type !== 'group' || !['project', 'task'].includes(dialog.group_type ?? '') || !info) {
        return true
    }
    return (Object.keys(HIDE_DAYS) as (keyof typeof HIDE_DAYS)[]).every(key => {
        if (!info[key] || (key === 'complete_at' && dialog.group_type !== 'task')) {
            return true
        }
        return Math.max(time(dialog.last_at), time(info[key])) + HIDE_DAYS[key] * 86_400_000 >= now
    })
}

/** 列表排序：置顶时间 → 待办数 → 有草稿 → 最后消息时间 */
export function compareDialogs(a: Dialog, b: Dialog, hasDraft: (id: number) => boolean): number {
    if (a.top_at || b.top_at) {
        return time(b.top_at) - time(a.top_at)
    }
    if ((a.todo_num ?? 0) > 0 || (b.todo_num ?? 0) > 0) {
        return (b.todo_num ?? 0) - (a.todo_num ?? 0)
    }
    const drafts = [hasDraft(a.id) ? 1 : 0, hasDraft(b.id) ? 1 : 0] as const
    if (drafts[0] || drafts[1]) {
        return drafts[1] - drafts[0]
    }
    return time(b.last_at) - time(a.last_at)
}

/**
 * 服务端数据合并到本地会话
 * - 服务端数据比本地旧（user_ms 小）时不覆盖未读数、unread_one、提及
 * - unread_one、mention_ids 里本地已读的消息剔除
 * - 最后消息时间比本地旧时不覆盖最后消息（last_force 例外）
 */
export function mergeDialog(original: Dialog, patch: DialogPatch, isRead: (msgId: number) => boolean): Dialog {
    const {last_force: force, ...data} = patch
    if (data.user_ms !== undefined && data.user_ms < (original.user_ms ?? 0)) {
        delete data.unread
        delete data.unread_one
        delete data.mention
        delete data.mention_ids
    }
    if (data.unread_one && isRead(data.unread_one)) {
        delete data.unread_one
    }
    if (data.mention_ids) {
        data.mention_ids = data.mention_ids.filter(id => !isRead(id))
    }
    if (!force && data.last_at && original.last_at && time(data.last_at) < time(original.last_at)) {
        delete data.last_at
        delete data.last_msg
    }
    return {...original, ...data}
}
