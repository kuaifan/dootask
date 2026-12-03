/**
 * 生成类场景（compose）：聊天输入、新建任务、新建项目、汇报整理、汇报分析
 * - sessionKey → 服务端的 scope，同一归属对象（sessionRef）恢复同一会话；其余 sessionKey 都是对话类（chat）
 * - 调用方 onBeforeSend 返回的 [[角色, 内容]] 折叠成补充设定（system）随消息发送
 */
import {$L} from '@/i18n'
import {partsText} from './protocol'
import type {AiChatMessage, AiTurn} from './agent'
import type {AiApplyResult, AiMessage} from './assistant'

export const COMPOSE_SCOPES: Readonly<Record<string, string>> = {
    'chat-message': 'message',
    'task-create': 'task',
    'project-create': 'project',
    'report-edit': 'report-edit',
    'report-analysis': 'report-analysis',
}

/** 留空提交时代替用户输入发出的文字（生成类场景的输入是可选补充） */
export function emptyComposeText(): string {
    return $L('请直接生成')
}

/** 归一化：去掉空条目；以 ++++ 结尾的条目与下一条同角色条目合并 */
export function normalizeContextEntries(context: unknown): AiMessage[] {
    if (!Array.isArray(context)) {
        return []
    }
    const normalized: AiMessage[] = []
    for (const entry of context) {
        if (!Array.isArray(entry) || entry.length < 2) {
            continue
        }
        const role = typeof entry[0] === 'string' ? entry[0].trim() : ''
        const content = typeof entry[1] === 'string' ? entry[1].trim() : ''
        if (!role || !content) {
            continue
        }
        const last = normalized.at(-1)
        if (last && last[0] === role && last[1].endsWith('++++')) {
            const previous = last[1].slice(0, -4)
            last[1] = previous ? `${previous}\n${content}` : content
            continue
        }
        normalized.push([role as AiMessage[0], content])
    }
    return normalized
}

/**
 * 把 onBeforeSend 的结果折叠成补充设定：
 * - 收到 [['human', 用户输入]]（留空提交时为 []），返回 [[角色, 内容], ...]
 * - 最后一条 human 里用户输入之前的部分（以 ++++ 合并进来的场景背景）也并入；assistant 条目不要
 */
export function buildComposeSystem(hook: ((context: AiMessage[]) => AiMessage[]) | undefined, text: string): string {
    if (!hook) {
        return ''
    }
    let entries: AiMessage[]
    try {
        entries = normalizeContextEntries(hook(text ? [['human', text]] : []))
    } catch (error) {
        console.warn('[AIAssistant] onBeforeSend error:', error)
        return ''
    }
    const lastHuman = entries.findLastIndex(entry => entry[0] === 'human')
    const sections: string[] = []
    entries.forEach(([role, content], index) => {
        if (index === lastHuman) {
            const prefix = text && content.endsWith(text) ? content.slice(0, -text.length) : (content === text ? '' : content)
            if (prefix.trim()) {
                sections.push(prefix.trim())
            }
        } else if (role !== 'assistant') {
            sections.push(content)
        }
    })
    return sections.join('\n\n')
}

/** 用户这一轮的输入（留空提交的代替文字算没有输入） */
export function composeInput(message: AiChatMessage | null): string {
    const text = message ? partsText(message.parts) : ''
    return text === emptyComposeText() ? '' : text
}

/** 交给 onRender / onApply 的数据 */
export function turnResult(turn: AiTurn, typeOf: (model: string) => string): AiApplyResult {
    const model = turn.assistant?.model ?? ''
    return {
        model,
        type: typeOf(model),
        prompt: composeInput(turn.user),
        rawOutput: turn.assistant ? partsText(turn.assistant.parts) : '',
    }
}
