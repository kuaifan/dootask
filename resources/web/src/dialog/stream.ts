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
            const data = JSON.parse(event.data) as {content?: unknown}
            receive(type, Number(event.lastEventId), String(data.content ?? ''))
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

/** 订阅一个流式正文地址（相对地址按服务器地址补全） */
export function subscribeStream(streamUrl: string): void {
    const url = /^https?:\/\//i.test(streamUrl) ? streamUrl : apiUrl(`../${streamUrl.replace(/^\//, '')}`)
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
