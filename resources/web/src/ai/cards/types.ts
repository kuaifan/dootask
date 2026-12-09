/** AI 结果卡片的数据 */
import type {InjectionKey} from 'vue'
import type {ProactiveSchedule} from '../proactive'
import type {ReportType} from '@/report/types'
import type {TaskListRow} from '../markdown'

/** 卡片用白底：放在聊天气泡等灰底上时由外层 provide(true)，默认浅灰底 */
export const cardRaisedKey: InjectionKey<boolean> = Symbol('AiCardRaised')

/** 卡片所在消息：助手消息或聊天机器人消息；canAct 为当前用户可操作（发起人） */
export interface CardContext {
    messageId?: number
    dialogMsgId?: number
    canAct: boolean
}

export interface CardState {
    status?: 'created' | 'submitted' | 'dismissed' | 'applied' | 'rolled_back' | string
    created?: {index: number, task_id: number}[]
    /** report_draft 提交后的汇报 */
    report_id?: number
    /** routine_proposal 建好的自定义项 */
    trigger_id?: number
    /** followup 「提醒 TA」发出的消息 */
    msg_id?: number
    /** followup 「延期一天」后的截止时间 */
    end_at?: string
    /** file_diff_preview / file_updated 对应的版本ID与写入模式 */
    version_id?: number
    applied_mode?: 'save' | 'draft'
    /** 谁点的（项目职责的卡片项目成员都能点） */
    by?: number
}

export interface BatchPreviewData {
    project_id?: number
    project_name?: string
    column?: string
    items?: {name?: string, content?: string, owner?: number[], start_at?: string, end_at?: string, custom_fields?: Record<string, unknown>}[]
}

export interface TaskListData {
    tasks?: TaskListRow[]
}

/** 日报 / 周报草稿（主动消息，主程序生成）：内容是 HTML，接收人沿用上一次 */
export interface ReportDraftData {
    type?: ReportType
    sign?: string
    title?: string
    content?: string
    receivers?: {userid: number, nickname: string}[]
    counts?: {done: number, unfinished: number}
}

/** 定时事项提议（AI 助手的 propose_routine） */
export interface RoutineProposalData {
    title?: string
    prompt?: string
    schedule?: ProactiveSchedule
}

/** 已记住（AI 员工私聊里自动记下的一条记忆） */
export interface MemorySavedData {
    id?: number
    content?: string
}

/** 跟进我派出的事（主动消息，主程序生成）：remind 是「提醒 TA」的默认文字，以 @负责人 开头 */
/** 风险卡（项目职责「风险巡检」）：overdue 逾期、unowned 没负责人、idle 长期没更新 */
export interface ProjectRiskData {
    task_id?: number
    name?: string
    kind?: 'overdue' | 'unowned' | 'idle'
    end_at?: string
    owners?: {userid: number, nickname: string}[]
    last_active?: string
    remind?: string
}

export interface FollowupData {
    task_id?: number
    name?: string
    project?: string
    start_at?: string
    end_at?: string
    overdue?: boolean
    owners?: {userid: number, nickname: string}[]
    /** 最后一次有人动过（任务改动或讨论区消息） */
    last_active?: string
    remind?: string
}

/** 文件差异预览卡（写前审阅：展示 diff，点「应用修改」调用 file/ai/patch 或写入草稿） */
export interface FileDiffPreviewData {
    file_id?: number
    name?: string
    base_version_id?: number
    summary?: string
    operations?: Record<string, unknown>[]
    target?: 'save' | 'draft'
    draft_content?: string
    draft_mode?: 'replace' | 'append' | 'replace_selection'
    diff?: {
        added_lines?: number
        removed_lines?: number
        unified?: string
        truncated?: boolean
    }
}

/** 文件已更新卡（写后回报：可打开文件或一键撤销至 prev_version_id） */
export interface FileUpdatedData {
    file_id?: number
    name?: string
    version_id?: number
    prev_version_id?: number
    summary?: string
    added_lines?: number
    removed_lines?: number
}
