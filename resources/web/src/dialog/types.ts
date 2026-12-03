/**
 * 会话、消息的数据结构（用到哪个字段再登记）
 */
import type {MessageData} from './message-desc'

/** 单聊对方的资料 */
export interface DialogUser {
    userid: number
    bot?: number
    profession?: string
    [key: string]: unknown
}

/** 项目群、任务群关联的项目 / 任务状态 */
export interface DialogGroupInfo {
    /** 项目 / 任务 ID */
    id?: number
    complete_at?: string | null
    deleted_at?: string | null
    archived_at?: string | null
    [key: string]: unknown
}

export interface DialogMessage extends MessageData {
    id: number
    dialog_id: number
    userid: number
    created_at?: string
    read_at?: string | null
    /** 消息分类：text、image、file、tag、todo… */
    mtype?: string
    /** 含链接 */
    link?: number
    /** 回复的消息 ID */
    reply_id?: number
    reply_num?: number
    /** 所在分段（AI 机器人私聊的会话分段，其余会话为 0） */
    session_id?: number
    /** 已读百分比（自己发的） */
    percentage?: number
    emoji?: {symbol: string, userids: number[]}[]
    /** 标注人 */
    tag?: number
    /** 设了待办 */
    todo?: number
    /** 待办都已完成（1 / 0） */
    todo_done?: number
    /** 未点开的红点（语音等） */
    dot?: number
    /** 转发自哪条消息 */
    forward_id?: number
    /** 编辑过 */
    modify?: number
    prev_id?: number
    next_id?: number
    [key: string]: unknown
}

export interface Dialog {
    id: number
    type: 'user' | 'group'
    /** 群类型：user（个人群）、all、department、project、task、okr */
    group_type?: string
    name?: string
    pinyin?: string
    avatar?: string
    /** 单聊对方 */
    dialog_user?: DialogUser | null
    /** 单聊对方已删除 */
    dialog_delete?: number
    bot?: number
    email?: string
    /** AI 机器人私聊当前打开的分段（两端共用；浮窗另看自己的分段） */
    session_id?: number
    /** AI 员工单聊不能继续发时的提示（员工停用、不在范围内、已退役的机器人） */
    ai_readonly?: string
    /** 未读数（含免打扰） */
    unread?: number
    /** 最早一条未读消息 */
    unread_one?: number
    mention?: number
    mention_ids?: number[]
    /** 手动标记为未读 */
    mark_unread?: number
    silence?: number
    hide?: number
    top_at?: string | null
    todo_num?: number
    color?: string
    last_at?: string | null
    last_msg?: DialogMessage | null
    /** 服务端生成这份数据的时间（毫秒），旧数据不覆盖新的未读状态 */
    user_ms?: number
    people?: number
    people_user?: number
    people_bot?: number
    /** 群主 */
    owner_id?: number
    /** 群管理员 */
    deputy_ids?: number[]
    /** OKR 群对应的 OKR ID */
    link_id?: number
    group_info?: DialogGroupInfo | null
    has_tag?: boolean
    has_todo?: boolean
    has_image?: boolean
    has_file?: boolean
    has_link?: boolean
    /** 置顶消息 */
    top_msg_id?: number
    /** 置顶人 */
    top_userid?: number
    [key: string]: unknown
}

/** 保存会话时的数据：可以只带部分字段；last_force 为真时最后消息无条件覆盖 */
export type DialogPatch = Partial<Dialog> & {id: number, last_force?: boolean}
