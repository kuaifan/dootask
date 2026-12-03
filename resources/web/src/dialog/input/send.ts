/**
 * 输入框交给会话窗口发送的内容
 */
import type {DialogMessage} from '../types'

/** 空为普通文本，md 为 Markdown，silence 为无声发送 */
export type SendType = '' | 'md' | 'silence'

export interface SendPayload {
    /** md 时为纯文本，否则为消息 HTML */
    content: string
    type: SendType
    /** 回复的消息 */
    reply?: DialogMessage
    /** 编辑的消息（发出后输入框已清掉编辑引用） */
    edit?: DialogMessage
}
