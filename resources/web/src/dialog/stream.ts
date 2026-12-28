/**
 * 机器人回复的流式正文（WebSocket 推送 type=msgStream {stream_url}）
 * - 每个窗口各自订阅（各窗口都有自己的连接）；同一地址只订阅一次，最多同时 10 个，超出时关掉最早的
 * - 事件流（SSE）：append 追加、replace 整段替换，data 为 {content}，事件 ID 是消息 ID；done 结束。出错 3 秒后重连，最多 5 次
 * - 只改本地已有的文本消息，且只改内存（最终内容由消息更新推送存下来）
 * - 追加的文字按字排队逐批写入（每 5ms 一批，排得越多一批越大），呈现打字效果；替换时清空排队直接写入
 */
import {onSocket} from '@/realtime/socket'
import {apiUrl} from '@/platform/url'
import {useMessageStore} from './messages'

declare module '@/realtime/socket' {
    interface SocketMessages {
        msgStream: {stream_url?: string}
    }
}

const MAX_STREAMS = 10
const RETRY_TIMES = 5
const RETRY_DELAY = 3000
const OUTPUT_INTERVAL = 5

const STREAM_CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/

/**
 * 校验并规范化 SSE 流式地址：
 * - 允许显式 http: / https: 绝对地址（兼容合法外链机器人 HTTPS SSE），拒绝带内嵌凭据、控制字符或反斜杠的地址
 * - 允许单 / 开头的相对路径（如 /ai/...）或安全相对路径，按服务器站点根地址补全后必须与 apiUrl('../') 严格同源
 * - 拒绝 // 协议相对地址、javascript: / data: / file: / ws: 等非 http(s) 协议与非法地址
 */
export function resolveStreamUrl(streamUrl: string): string | null {
    if (typeof streamUrl !== 'string') {
        return null
    }
    const trimmed = streamUrl.trim()
    if (!trimmed || STREAM_CONTROL_CHAR_RE.test(trimmed) || trimmed.includes('\\')) {
        return null
    }
    if (/^https?:\/\//i.test(trimmed)) {
        try {
            const parsed = new URL(trimmed)
            if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname || parsed.username || parsed.password) {
                return null
            }
            return parsed.href
        } catch {
            return null
        }
    }
    // 拒绝协议相对地址（//...）以及任何非 http(s) 协议（如 javascript:、data:、file:、ws:）
    if (trimmed.startsWith('//') || /^[^/?#]*:/.test(trimmed)) {
        return null
    }
    try {
        const base = new URL(apiUrl('../'))
        if (base.protocol !== 'http:' && base.protocol !== 'https:') {
            return null
        }
        const parsed = new URL(trimmed.replace(/^\//, ''), base)
        if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.origin !== base.origin) {
            return null
        }
        return parsed.href
    } catch {
        return null
    }
}

interface Stream {
    url: string
    source: EventSource | null
    retry: number
    timer?: ReturnType<typeof setTimeout>
}

const streams: Stream[] = []
const queues = new Map<number, {chars: string[], timer?: ReturnType<typeof setTimeout>}>()

/** 一批写入的字数：排队越多一批越大 */
export function batchSize(length: number): number {
    if (length <= 5) {
        return 1
    }
    if (length <= 20) {
        return 2
    }
    return length <= 50 ? 5 : 10
}

function textMessage(id: number) {
    if (!Number.isInteger(id) || id <= 0) {
        return undefined
    }
    const message = useMessageStore().find(id)
    return message?.type === 'text' ? message : undefined
}

function setText(id: number, text: (current: string) => string) {
    const message = textMessage(id)
    if (message) {
        message.msg = {...message.msg, text: text(typeof message.msg?.text === 'string' ? message.msg.text : '')}
    }
}

function output(id: number) {
    const queue = queues.get(id)
    if (!queue) {
        return
    }
    const batch = queue.chars.splice(0, batchSize(queue.chars.length)).join('')
    setText(id, current => current + batch)
    if (queue.chars.length === 0) {
        queues.delete(id)
        return
    }
    queue.timer = setTimeout(() => output(id), OUTPUT_INTERVAL)
}

function receive(type: 'append' | 'replace', id: number, content: string) {
    if (!textMessage(id)) {
        return
    }
    const queue = queues.get(id)
    if (type === 'replace') {
        clearTimeout(queue?.timer)
        queues.delete(id)
        setText(id, () => content)
        return
    }
    if (!content) {
        return
    }
    if (queue) {
        queue.chars.push(...content)
        return
    }
    queues.set(id, {chars: [...content]})
    output(id)
}

function close(stream: Stream) {
    clearTimeout(stream.timer)
    stream.source?.close()
    stream.source = null
    const index = streams.indexOf(stream)
    if (index > -1) {
        streams.splice(index, 1)
    }
}

function connect(stream: Stream) {
    const source = new EventSource(stream.url)
    stream.source = source
    const onData = (type: 'append' | 'replace') => (event: MessageEvent<string>) => {
        stream.retry = RETRY_TIMES
        try {
            const id = Number(event.lastEventId)
            if (!Number.isInteger(id) || id <= 0) {
                return
            }
            const parsed: unknown = JSON.parse(event.data)
            if (!parsed || typeof parsed !== 'object') {
                return
            }
            const content = (parsed as {content?: unknown}).content
            receive(type, id, typeof content === 'string' ? content : String(content ?? ''))
        } catch (error) {
            console.warn('[msgStream] parse', error)
        }
    }
    source.addEventListener('append', onData('append'))
    source.addEventListener('replace', onData('replace'))
    source.addEventListener('done', () => close(stream))
    source.addEventListener('error', () => {
        source.close()
        stream.source = null
        if (stream.retry-- > 0) {
            stream.timer = setTimeout(() => connect(stream), RETRY_DELAY)
        } else {
            close(stream)
        }
    })
}

/** 订阅一个流式正文地址（相对地址按服务器地址补全；非法地址直接忽略） */
export function subscribeStream(streamUrl: string): void {
    const url = resolveStreamUrl(streamUrl)
    if (!url) {
        console.warn('[msgStream] invalid stream_url', streamUrl)
        return
    }
    if (streams.some(stream => stream.url === url)) {
        return
    }
    const stream: Stream = {url, source: null, retry: RETRY_TIMES}
    streams.push(stream)
    connect(stream)
    if (streams.length > MAX_STREAMS) {
        close(streams[0]!)
    }
}

onSocket('msgStream', ({stream_url: url}) => {
    if (url) {
        subscribeStream(url)
    }
})
