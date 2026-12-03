/**
 * 聊天输入的 AI 生成：根据会话背景写一条消息
 * - 发给模型的消息：系统提示（带语言策略）→ 背景（会话信息、成员、最近 15 条消息、引用的消息、当前草稿）→ 用户这轮的输入
 */
import {hasUserInput, htmlPlainText, withLanguagePreference, type AiMessage} from '@/ai/assistant'
import {$L} from '@/i18n'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import {messageDesc} from '../message-desc'
import {useMessageStore} from '../messages'
import type {Dialog, DialogMessage} from '../types'

const MESSAGE_PROMPT = `你是一名沟通助手，帮助用户编写即时消息。

写作要求：
1. 生成简短、得体的消息，语气符合业务沟通场景
2. 可使用 Markdown 基础格式（加粗、列表），但不要输出代码块或 JSON
3. 如有引用内容或草稿，自然呼应相关要点
4. 默认生成简短消息（一到几句话），仅在用户明确要求时才写长

输出规范：
- 仅返回可直接发送的消息内容
- 禁止添加额外说明或引导语`

const MEMBER_LIMIT = 10
const RECENT_LIMIT = 15

function cut(text: string, max: number): string {
    const chars = Array.from(text.trim())
    return chars.length > max ? `${chars.slice(0, max).join('')}...` : chars.join('')
}

function nickname(userid: number): string {
    const user = useUserStore()
    if (userid === user.userId) {
        return user.info.nickname ?? ''
    }
    return useUserBasicStore().request(userid)?.nickname ?? ''
}

function summary(message: DialogMessage): string {
    return htmlPlainText(messageDesc(message), 300)
}

/** 背景 */
/** quoted：引用的消息 */
export function messageBackground(dialog: Dialog, quoted: DialogMessage | undefined, draftHtml: string): string {
    const lines: string[] = []
    const info = [
        dialog.name && `名称：${cut(dialog.name, 60)}`,
        `类型：${dialog.type === 'group' ? $L('群聊') : $L('单聊')}`,
        dialog.group_type && `分类：${cut(dialog.group_type, 60)}`,
    ].filter(Boolean) as string[]
    lines.push('## 会话信息', ...info)

    const recent = useMessageStore().messages
        .filter(message => message.dialog_id === dialog.id)
        .sort((a, b) => a.id - b.id)

    const members: string[] = []
    const addMember = (name: string) => {
        const clean = cut(name, 30)
        if (clean && !members.includes(clean) && members.length < MEMBER_LIMIT) {
            members.push(clean)
        }
    }
    if (dialog.dialog_user) {
        addMember(nickname(dialog.dialog_user.userid))
    }
    for (const message of recent.toReversed()) {
        addMember(nickname(message.userid))
    }
    addMember(nickname(useUserStore().userId))
    if (members.length > 0) {
        lines.push('## 会话成员', members.join('，'))
    }

    const latest: string[] = []
    for (const message of recent.toReversed()) {
        if (latest.length >= RECENT_LIMIT) {
            break
        }
        const text = summary(message)
        if (text) {
            latest.unshift(`- ${nickname(message.userid) || $L('成员')}：${text}`)
        }
    }
    if (latest.length > 0) {
        lines.push('## 最近消息', ...latest)
    }

    const quotedText = quoted ? summary(quoted) : ''
    if (quoted && quotedText) {
        const name = nickname(quoted.userid)
        lines.push('## 引用消息', name ? `${name}：${quotedText}` : quotedText)
    }

    const draft = htmlPlainText(draftHtml, 500)
    if (draft) {
        lines.push('## 当前草稿', draft)
    }
    return lines.join('\n')
}

export function messageMessages(background: string, context: AiMessage[]): AiMessage[] {
    let text = background
    if (hasUserInput(context)) {
        text += '\n----\n请根据以上信息，结合以下用户输入的内容生成消息：++++'
    }
    return [['system', withLanguagePreference(MESSAGE_PROMPT)], ['human', text], ...context]
}
