/**
 * AI 助手的对外约定：其他领域通过 ai.assistant 命令打开助手（新建项目 / 任务、聊天输入、汇报整理、汇报分析）
 * - sessionKey 决定场景：生成类（见 compose.ts 的 COMPOSE_SCOPES）按 sessionRef 恢复会话；其余为对话类
 * - onBeforeSend 拿到用户这轮的消息（留空提交时为空数组），返回实际发给模型的消息（调用方在前面插入系统提示和背景）
 * - onRender 把回复转成展示文本（如 JSON 转成可读内容），返回 null 按原文显示
 * - onApply 在用户点"应用"时调用，返回 false 或 Promise 失败时不关闭、不触发 onAfterApply
 * - AI 助手是否可用看 useMicroAppStore().assistantVisible（装了 AI 应用、成员在 AI 助手的工作范围内；App 里还要系统设置已取到且没隐藏 AI）
 */
import {languageList, languageName} from '@/i18n'

export type AiRole = 'system' | 'human' | 'assistant'

/** 一条模型消息：[角色, 内容] */
export type AiMessage = [AiRole, string]

export interface AiApplyResult {
    /** 模型原始输出（Markdown） */
    rawOutput: string
    /** 用的模型 */
    model: string
    /** 模型类型（服务商） */
    type: string
    /** 用户这一轮的输入（留空提交时为空串） */
    prompt: string
}

export interface AiAssistantRequest {
    /** chat：右下角浮窗（全局入口）；modal：居中弹窗（默认） */
    displayMode?: 'chat' | 'modal'
    /** 场景键 */
    sessionKey: string
    /** 场景里的对象（如汇报 ID） */
    sessionRef?: string | number
    /** 浮窗打开 AI 助手私聊里的指定分段 */
    sessionId?: number
    /** 默认"AI 助手" */
    title?: string
    /** 输入框提示（App 原生弹窗里作为首屏说明） */
    placeholder?: string
    /** 示例要求（只用于 App 原生弹窗的首屏，点了填入输入框；调用方翻译好） */
    examples?: string[]
    /** 输入框预填的内容 */
    prompt?: string
    /** 打开后直接发送（不等用户输入） */
    autoSubmit?: boolean
    /** 应用按钮文字，默认"应用此内容" */
    applyButtonText?: string
    /** 显示应用按钮，默认 true */
    showApplyButton?: boolean
    onBeforeSend?: (context: AiMessage[]) => AiMessage[]
    onRender?: (result: AiApplyResult) => string | null
    onApply?: (result: AiApplyResult) => boolean | void | Promise<unknown>
    /** 应用成功、弹窗关闭并释放焦点陷阱后调用（如把焦点放回目标编辑器） */
    onAfterApply?: () => void
}

/** 系统条件性提示块占位符，后端替换为用户上下文 + 资源格式指南 */
const SYSTEM_OPTIONAL_PROMPTS = '{{SYSTEM_OPTIONAL_PROMPTS}}'

/** 在系统提示后追加输出语言策略（按界面语言）和条件性提示块占位符 */
export function withLanguagePreference(prompt: string): string {
    const label = languageList[languageName] || languageName
    const language = `输出语言策略：
- 默认使用 ${label} 输出。
- 即使上下文或引用包含其他语言，也保持 ${label} 输出。
- 仅当我明确指定其他语言时，才切换到该语言。`
    return `${prompt}\n\n${language}\n\n${SYSTEM_OPTIONAL_PROMPTS}`
}

/** 用户这轮是否带了补充输入（第一条是 human） */
export function hasUserInput(context: readonly AiMessage[]): boolean {
    return context[0]?.[0] === 'human'
}

/** 从模型输出里取出 JSON 对象：原文、```json 代码块、第一个 { 到最后一个 } 依次尝试 */
export function parseJsonOutput(content: string): Record<string, unknown> | null {
    const raw = content.trim()
    if (!raw) {
        return null
    }
    const candidates = [raw]
    const block = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim()
    if (block) {
        candidates.push(block)
    }
    const start = raw.indexOf('{')
    const end = raw.lastIndexOf('}')
    if (start !== -1 && end > start) {
        candidates.push(raw.slice(start, end + 1))
    }
    for (const candidate of candidates) {
        try {
            const value: unknown = JSON.parse(candidate)
            if (value && typeof value === 'object' && !Array.isArray(value)) {
                return value as Record<string, unknown>
            }
        } catch {
            // 试下一个
        }
    }
    return null
}

/** 列表类字段 → 去空的字符串数组（数组里的对象取 name / title / label / value；字符串按换行、逗号、分号、竖线拆开） */
export function textList(value: unknown): string[] {
    if (Array.isArray(value)) {
        return value.map(item => {
            if (item && typeof item === 'object') {
                const record = item as Record<string, unknown>
                const text = record['name'] ?? record['title'] ?? record['label'] ?? record['value']
                return typeof text === 'string' ? text.trim() : ''
            }
            return item == null ? '' : String(item).trim()
        }).filter(Boolean)
    }
    if (typeof value === 'string') {
        return value.split(/[\n\r,，;；|]/).map(item => item.trim()).filter(Boolean)
    }
    return []
}

/** 第一个非空字符串字段 */
export function firstText(...values: unknown[]): string {
    for (const value of values) {
        if (typeof value === 'string' && value.trim()) {
            return value.trim()
        }
    }
    return ''
}

/** 生成中的 JSON 回复（可能还没写完）：从 key 的冒号后起读一个字符串；没有该字段时为 null */
export function partialString(raw: string, key: string): string | null {
    const match = new RegExp(`"${key}"\\s*:\\s*"`).exec(raw)
    if (!match) {
        return null
    }
    const body = /^(?:[^"\\]|\\.)*/.exec(raw.slice(match.index + match[0].length))![0]
    // 末尾写到一半的转义（\、\u12）先去掉
    const safe = body.replace(/\\(?:u[0-9a-fA-F]{0,3})?$/, '')
    try {
        return JSON.parse(`"${safe}"`) as string
    } catch {
        return null
    }
}

/** 生成中的 JSON 回复：key 对应数组里已写完的字符串 */
export function partialList(raw: string, key: string): string[] {
    const match = new RegExp(`"${key}"\\s*:\\s*\\[`).exec(raw)
    if (!match) {
        return []
    }
    const items: string[] = []
    for (const [literal] of raw.slice(match.index + match[0].length).matchAll(/"(?:[^"\\]|\\.)*"|\]/g)) {
        if (literal === ']') {
            break
        }
        try {
            items.push(JSON.parse(literal) as string)
        } catch {
            // 跳过
        }
    }
    return items
}

const BLOCK_TAGS = 'p,div,li,h1,h2,h3,h4,h5,h6,tr,blockquote,pre'

/** HTML 正文 → 纯文本（块级元素换行，空行合并），超长截断加省略号（作为发给模型的背景） */
export function htmlPlainText(html: string, max = 8000): string {
    const doc = new DOMParser().parseFromString(html || '', 'text/html')
    doc.querySelectorAll('br').forEach(br => br.replaceWith('\n'))
    doc.querySelectorAll(BLOCK_TAGS).forEach(el => el.append('\n'))
    const text = (doc.body.textContent ?? '').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim()
    const chars = Array.from(text)
    return chars.length > max ? `${chars.slice(0, max).join('')}...` : text
}
