import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {renderMarkdown} from '@/ui/markdown/render'
import {useMessageStore} from './messages'
import {batchSize, resolveStreamUrl, subscribeStream} from './stream'
import {formatTextMessage} from './text-format'
import type {DialogMessage} from './types'

class FakeEventSource {
    static instances: FakeEventSource[] = []
    readonly url: string
    closed = false
    private listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>()

    constructor(url: string) {
        this.url = url
        FakeEventSource.instances.push(this)
    }

    addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
        const list = this.listeners.get(type) ?? []
        list.push(listener)
        this.listeners.set(type, list)
    }

    emit(type: string, data = '', lastEventId = '') {
        const event = {data, lastEventId} as MessageEvent<string>
        this.listeners.get(type)?.forEach(fn => fn(event))
    }

    close() {
        this.closed = true
    }
}

const msg = (id: number, extra: Partial<DialogMessage> = {}): DialogMessage => ({
    id,
    dialog_id: 1,
    dialog_type: 'group',
    userid: 2,
    type: 'text',
    msg: {text: ''},
    created_at: '2026-12-28 10:00:00',
    ...extra,
})

beforeEach(() => {
    setActivePinia(createPinia())
    FakeEventSource.instances = []
    vi.stubGlobal('EventSource', FakeEventSource)
})

afterEach(() => {
    // 触发 done 释放模块内保存的活动连接，避免用例间串扰
    for (const source of [...FakeEventSource.instances]) {
        source.emit('done')
    }
    vi.unstubAllGlobals()
    vi.clearAllMocks()
    vi.useRealTimers()
})

describe('resolveStreamUrl', () => {
    it('允许同源相对路径（含 /ai/...）与合法外链 http(s) SSE', () => {
        expect(resolveStreamUrl('/ai/stream/123')).toBe('http://localhost:3000/ai/stream/123')
        expect(resolveStreamUrl('ai/stream/456?token=abc')).toBe('http://localhost:3000/ai/stream/456?token=abc')
        expect(resolveStreamUrl('./ai/stream')).toBe('http://localhost:3000/ai/stream')
        expect(resolveStreamUrl('https://bot.example.com/sse?id=1')).toBe('https://bot.example.com/sse?id=1')
        expect(resolveStreamUrl('http://127.0.0.1:8080/sse')).toBe('http://127.0.0.1:8080/sse')
    })

    it('拒绝危险协议、协议相对地址、反斜杠跳域、控制字符与凭据欺骗 URL', () => {
        const invalid = [
            '',
            '   ',
            'javascript:alert(1)',
            'JAVASCRIPT:alert(1)',
            'data:text/event-stream,data:hi',
            'vbscript:msgbox(1)',
            'file:///etc/passwd',
            'ftp://evil.com/sse',
            'ws://evil.com/sse',
            '//evil.com/sse',
            '///evil.com/sse',
            '/\\evil.com/sse',
            '\\/evil.com/sse',
            'https://good.com@evil.com/sse',
            'https://user:pass@evil.com/sse',
            'https://evil.com/sse\r\nX-Inject: 1',
            '/ai/stream\nfoo',
        ]
        for (const url of invalid) {
            expect(resolveStreamUrl(url), url).toBeNull()
        }
    })
})

describe('subscribeStream 与 SSE 安全防线', () => {
    it('非法 URL 不建立 EventSource 连接', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        subscribeStream('javascript:alert(1)')
        subscribeStream('//evil.com/sse')
        subscribeStream('data:text/event-stream,hi')
        expect(FakeEventSource.instances).toHaveLength(0)
        expect(warn).toHaveBeenCalledTimes(3)
    })

    it('合法相对路径与外链 HTTPS 正常订阅且去重', () => {
        subscribeStream('/ai/stream/1')
        subscribeStream('/ai/stream/1')
        subscribeStream('https://bot.example.com/stream/2')
        expect(FakeEventSource.instances.map(item => item.url)).toEqual([
            'http://localhost:3000/ai/stream/1',
            'https://bot.example.com/stream/2',
        ])
    })

    it('只修改本地已存在的 text 消息，忽略不存在消息与非 text 消息', () => {
        const store = useMessageStore()
        store.save([
            msg(10, {type: 'text', msg: {text: '初始'}}),
            msg(11, {type: 'file', msg: {text: '不动'}}),
        ])
        subscribeStream('/ai/stream/check')
        const source = FakeEventSource.instances[0]!

        source.emit('replace', JSON.stringify({content: '新内容'}), '10')
        source.emit('replace', JSON.stringify({content: '篡改文件'}), '11')
        source.emit('replace', JSON.stringify({content: '幽灵消息'}), '999')
        source.emit('replace', JSON.stringify({content: '非法ID'}), 'abc')

        expect(store.find(10)?.msg?.text).toBe('新内容')
        expect(store.find(11)?.msg?.text).toBe('不动')
        expect(store.find(999)).toBeUndefined()
    })

    it('SSE 注入 XSS 载荷经富文本与 Markdown 渲染后被彻底净化', () => {
        const store = useMessageStore()
        store.save([
            msg(20, {type: 'text', msg: {text: ''}}),
            msg(21, {type: 'text', msg: {type: 'md', text: ''}}),
        ])
        subscribeStream('https://bot.example.com/stream/xss')
        const source = FakeEventSource.instances[0]!
        const payload = '<p>正常回复</p><img src=x onerror="alert(1)"><script>alert(2)</script><a href="javascript:alert(3)">点我</a>'

        source.emit('replace', JSON.stringify({content: payload}), '20')
        source.emit('replace', JSON.stringify({content: payload}), '21')

        const textHtml = formatTextMessage(String(store.find(20)?.msg?.text ?? ''), 1)
        const mdHtml = renderMarkdown(String(store.find(21)?.msg?.text ?? ''))

        for (const html of [textHtml, mdHtml]) {
            expect(html).toContain('正常回复')
            expect(html).not.toMatch(/<script/i)
            expect(html).not.toMatch(/\bonerror\s*=/i)
            expect(html).not.toContain('javascript:')
        }
    })

    it('batchSize 随排队长度增大', () => {
        expect(batchSize(3)).toBe(1)
        expect(batchSize(10)).toBe(2)
        expect(batchSize(30)).toBe(5)
        expect(batchSize(80)).toBe(10)
    })
})
