/**
 * DooTask Agent 协议客户端
 * - PartsBuilder：把 AG-UI 事件归约成消息片段（parts），规则与插件 engine/events.py 的 PartsBuilder 一致
 * - subscribeRun：订阅 Run 的事件流（SSE），断线或等待确认时按游标续传
 */

/** 工具结果最多保留的字数（按字符，与插件一致） */
export const TOOL_RESULT_PREVIEW = 600

export const ACTIVITY_PLAN = 'plan'
export const ACTIVITY_CARD = 'dootask.card'
export const ERROR_CANCELLED = 'cancelled'

/** 消息状态（进行中：pending、streaming、waiting_confirm） */
export type AiMessageStatus = 'pending' | 'streaming' | 'waiting_confirm' | 'done' | 'cancelled' | 'error'

const ACTIVE_STATUS: readonly string[] = ['pending', 'streaming', 'waiting_confirm']

export function isActiveStatus(status: string | undefined): boolean {
    return !!status && ACTIVE_STATUS.includes(status)
}

export interface TextPart {
    type: 'text' | 'reasoning'
    id: string
    text: string
    started_at?: number
    ended_at?: number
}

export interface ToolPart {
    type: 'tool'
    id: string
    name: string
    title: string
    args: string
    status: 'running' | 'done' | 'error'
    started_at?: number
    risk?: string
    result?: string
}

export interface StepPart {
    type: 'step'
    id: string
    items: unknown[]
}

export interface CardPart {
    type: 'card'
    id: string
    [key: string]: unknown
}

export interface ConfirmPart {
    type: 'confirm'
    id: string
    status: 'pending' | 'approved' | 'rejected' | string
    summary: string
    command?: unknown
    risk?: unknown
    targets: unknown[]
    expires_at: number | null
    by?: unknown
}

/** 用户消息里的图片 */
export interface ImagePart {
    type: 'image'
    url: string
    [key: string]: unknown
}

export type AiPart = TextPart | ToolPart | StepPart | CardPart | ConfirmPart | ImagePart

/** AG-UI 事件（只声明用到的字段） */
export interface AgEvent {
    type: string
    messageId?: string
    toolCallId?: string
    toolCallName?: string
    delta?: string
    timestamp?: number
    metadata?: Record<string, unknown>
    content?: unknown
    activityType?: string
    input?: {resume?: ResumeItem[]}
    outcome?: {type?: string, interrupts?: InterruptItem[]}
    code?: string
    message?: string
}

interface ResumeItem {
    interruptId?: string
    status?: string
    payload?: {approved?: unknown}
    metadata?: {status?: string, by?: unknown}
}

interface InterruptItem {
    id: string
    reason?: string
    message?: string
    expiresAt?: string
    metadata?: {command?: unknown, risk?: unknown, targets?: unknown[]}
}

/** 与插件 _epoch 一致：只认 YYYY-MM-DDTHH:MM:SSZ，解析不了为 0；没有过期时间为 null */
function epoch(value: string | undefined): number | null {
    if (!value) {
        return null
    }
    return /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value) ? Math.floor(Date.parse(value) / 1000) : 0
}

function record(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' ? value as Record<string, unknown> : {}
}

export class PartsBuilder {
    parts: AiPart[]

    constructor(parts: readonly AiPart[] = []) {
        this.parts = parts.map(part => ({...part}))
    }

    private find<T extends AiPart['type']>(type: T, id: string | undefined): Extract<AiPart, {type: T}> | undefined {
        for (let i = this.parts.length - 1; i >= 0; i--) {
            const part = this.parts[i]!
            if (part.type === type && 'id' in part && part.id === id) {
                return part as Extract<AiPart, {type: T}>
            }
        }
        return undefined
    }

    private ensureText(type: 'text' | 'reasoning', id = ''): TextPart {
        let part = this.find(type, id) as TextPart | undefined
        if (!part) {
            part = {type, id, text: ''}
            this.parts.push(part)
        }
        return part
    }

    apply(event: AgEvent | null | undefined): void {
        if (!event || typeof event !== 'object') {
            return
        }
        switch (event.type) {
            case 'TEXT_MESSAGE_START':
                this.parts.push({type: 'text', id: event.messageId ?? '', text: ''})
                break
            case 'TEXT_MESSAGE_CONTENT':
                this.ensureText('text', event.messageId).text += event.delta || ''
                break
            case 'REASONING_START':
                this.parts.push({type: 'reasoning', id: event.messageId ?? '', text: '', started_at: event.timestamp})
                break
            case 'REASONING_END': {
                const part = this.find('reasoning', event.messageId) as TextPart | undefined
                if (part) {
                    part.ended_at = event.timestamp
                }
                break
            }
            case 'REASONING_MESSAGE_CONTENT':
                this.ensureText('reasoning', event.messageId).text += event.delta || ''
                break
            case 'TOOL_CALL_START':
                this.parts.push({
                    type: 'tool',
                    id: event.toolCallId ?? '',
                    name: event.toolCallName || '',
                    title: event.toolCallName || '',
                    args: '',
                    status: 'running',
                    started_at: event.timestamp,
                })
                break
            case 'TOOL_CALL_ARGS': {
                const part = this.find('tool', event.toolCallId)
                if (part) {
                    part.args += event.delta || ''
                }
                break
            }
            case 'TOOL_CALL_END': {
                const part = this.find('tool', event.toolCallId)
                const meta = event.metadata ?? {}
                if (part && meta['title']) {
                    part.title = String(meta['title'])
                }
                if (part && meta['risk']) {
                    part.risk = String(meta['risk'])
                }
                break
            }
            case 'TOOL_CALL_RESULT': {
                const part = this.find('tool', event.toolCallId)
                if (part) {
                    part.status = event.metadata?.['error'] ? 'error' : 'done'
                    part.result = Array.from(String(event.content ?? '')).slice(0, TOOL_RESULT_PREVIEW).join('')
                }
                break
            }
            case 'ACTIVITY_SNAPSHOT': {
                const content = record(event.content)
                const id = event.messageId ?? ''
                if (event.activityType === ACTIVITY_PLAN) {
                    const items = Array.isArray(content['todos']) ? content['todos'] : []
                    const part = this.find('step', id)
                    if (part) {
                        part.items = items
                    } else {
                        this.parts.push({type: 'step', id, items})
                    }
                } else if (event.activityType === ACTIVITY_CARD) {
                    const part = this.find('card', id)
                    if (part) {
                        Object.assign(part, content)
                    } else {
                        this.parts.push({type: 'card', ...content, id})
                    }
                }
                break
            }
            case 'RUN_STARTED':
                // 确认后恢复的新一段：input.resume 带各确认项的结果
                for (const item of event.input?.resume ?? []) {
                    const part = this.find('confirm', item.interruptId)
                    if (!part) {
                        continue
                    }
                    const meta = item.metadata ?? {}
                    part.status = item.status === 'cancelled' ? 'rejected' : meta.status || (item.payload?.approved ? 'approved' : 'rejected')
                    if (meta.by) {
                        part.by = meta.by
                    }
                }
                break
            case 'RUN_FINISHED':
                if (event.outcome?.type === 'interrupt') {
                    for (const item of event.outcome.interrupts ?? []) {
                        if (item.reason !== 'confirmation' || this.find('confirm', item.id)) {
                            continue
                        }
                        const meta = item.metadata ?? {}
                        this.parts.push({
                            type: 'confirm',
                            id: item.id,
                            status: 'pending',
                            summary: item.message || '',
                            command: meta.command,
                            risk: meta.risk,
                            targets: meta.targets ?? [],
                            expires_at: epoch(item.expiresAt),
                        })
                    }
                }
                break
            case 'RUN_ERROR':
                for (const part of this.parts) {
                    if (part.type === 'tool' && part.status === 'running') {
                        part.status = 'error'
                    }
                }
                break
        }
    }
}

/** 正文（只取文字片段） */
export function partsText(parts: readonly AiPart[] | undefined): string {
    return (parts ?? []).filter((part): part is TextPart => part.type === 'text').map(part => part.text || '').join('')
}

/** 还没有任何可见内容（显示"等待 AI 回复..."） */
export function partsEmpty(parts: readonly AiPart[] | undefined): boolean {
    return !(parts ?? []).some(part => part.type === 'text' || part.type === 'reasoning' ? !!part.text.trim() : true)
}

/** RUN_FINISHED 是否为等待确认的中断 */
export function isInterrupt(event: AgEvent | undefined): boolean {
    return event?.type === 'RUN_FINISHED' && event.outcome?.type === 'interrupt'
}

/** 解析一段 SSE（id: / data: 行），data 不是 JSON 时返回 null */
export function parseBlock(block: string): {id: string, data: AgEvent} | null {
    let id = ''
    const data: string[] = []
    for (const line of block.split('\n')) {
        if (line.startsWith('id:')) {
            id = line.slice(3).trim()
        } else if (line.startsWith('data:')) {
            data.push(line.slice(5).replace(/^ /, ''))
        }
    }
    if (data.length === 0) {
        return null
    }
    try {
        return {id, data: JSON.parse(data.join('\n')) as AgEvent}
    } catch {
        return null
    }
}

export type RunOutcome = 'success' | 'cancelled' | 'error' | 'gone'

export interface RunResult {
    outcome: RunOutcome
    error?: string
}

export interface SubscribeOptions {
    /** 完整事件地址（含 token） */
    url: string
    /** 起始游标，不传从头回放 */
    offset?: string
    onEvent: (event: AgEvent, id: string) => void
    onDone?: (result: RunResult) => void
    /** 连续失败重试次数 */
    maxRetry?: number
}

/**
 * 订阅 Run 事件流
 * - 插件在第一个终止事件（RUN_FINISHED / RUN_ERROR）后结束连接
 * - RUN_FINISHED 带 interrupt 表示等待确认，从游标继续订阅直到真正结束；RUN_ERROR 的 code 为 cancelled 表示被停止
 * - 404 或连上后一个新事件都没有：Run 已结束或过期（gone）
 */
export function subscribeRun({url, offset = '', onEvent, onDone, maxRetry = 5}: SubscribeOptions): {close: () => void} {
    let cursor = offset
    let closed = false
    let retry = 0
    let controller: AbortController | null = null
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (result: RunResult) => {
        if (closed) {
            return
        }
        closed = true
        onDone?.(result)
    }

    const connect = async () => {
        if (closed) {
            return
        }
        controller = new AbortController()
        const target = cursor ? `${url}${url.includes('?') ? '&' : '?'}offset=${encodeURIComponent(cursor)}` : url
        let received = 0
        let terminal: RunResult | null = null
        try {
            const response = await fetch(target, {headers: {Accept: 'text/event-stream'}, signal: controller.signal})
            if (response.status === 404) {
                finish({outcome: 'gone'})
                return
            }
            if (!response.ok || !response.body) {
                throw new Error(`HTTP ${response.status}`)
            }
            const reader = response.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''
            for (;;) {
                const {value, done} = await reader.read()
                if (done) {
                    break
                }
                buffer += decoder.decode(value, {stream: true}).replace(/\r\n/g, '\n')
                let index
                while ((index = buffer.indexOf('\n\n')) >= 0) {
                    const message = parseBlock(buffer.slice(0, index))
                    buffer = buffer.slice(index + 2)
                    if (!message || closed) {
                        continue
                    }
                    if (message.id) {
                        cursor = message.id
                    }
                    received++
                    retry = 0
                    onEvent(message.data, message.id)
                    if (message.data.type === 'RUN_ERROR') {
                        terminal = message.data.code === ERROR_CANCELLED ? {outcome: 'cancelled'} : {outcome: 'error', error: message.data.message || ''}
                    } else if (message.data.type === 'RUN_FINISHED') {
                        terminal = isInterrupt(message.data) ? null : {outcome: 'success'}
                    }
                }
            }
        } catch (error) {
            if (closed) {
                return
            }
            if (retry++ >= maxRetry) {
                finish({outcome: 'error', error: error instanceof Error ? error.message : 'network'})
                return
            }
            timer = setTimeout(connect, Math.min(1000 * retry, 5000))
            return
        }
        if (closed) {
            return
        }
        if (terminal) {
            finish(terminal)
        } else if (received === 0) {
            finish({outcome: 'gone'})
        } else {
            // 等待确认或连接被中断：从游标续传
            timer = setTimeout(connect, 0)
        }
    }

    void connect()

    return {
        close() {
            if (closed) {
                return
            }
            closed = true
            clearTimeout(timer)
            controller?.abort()
        },
    }
}
