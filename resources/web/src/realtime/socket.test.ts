import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {closeSocket, configureSocket, connectSocket, onSocket, onSocketMessage, requestSocket, socketFd, socketState} from './socket'

declare module './socket' {
    interface SocketMessages {
        report: {action: string}
    }
}

class FakeSocket {
    static CONNECTING = 0
    static OPEN = 1
    static instances: FakeSocket[] = []
    readyState = FakeSocket.CONNECTING
    sent: Record<string, unknown>[] = []
    onopen: (() => void) | null = null
    onmessage: ((event: {data: string}) => void) | null = null
    onclose: (() => void) | null = null
    onerror: (() => void) | null = null

    constructor(public url: string) {
        FakeSocket.instances.push(this)
    }

    send(data: string) {
        this.sent.push(JSON.parse(data))
    }

    close() {
        this.readyState = 3
    }

    open() {
        this.readyState = FakeSocket.OPEN
        this.onopen?.()
    }

    receive(message: unknown) {
        this.onmessage?.({data: JSON.stringify(message)})
    }

    drop() {
        this.readyState = 3
        this.onclose?.()
    }
}

const latest = () => FakeSocket.instances.at(-1)!
const flush = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
    FakeSocket.instances = []
    vi.stubGlobal('WebSocket', FakeSocket)
})

afterEach(() => {
    closeSocket()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    configureSocket({opened: () => {}, decode: message => message, authExpired: () => {}})
})

describe('连接', () => {
    it('地址带身份参数，open 消息记下连接号', async () => {
        connectSocket('tk')
        const ws = latest()
        expect(ws.url).toMatch(/^ws:\/\/localhost:3000\/ws\?action=web&token=tk&language=\w+&platform=web$/)
        ws.open()
        expect(socketState).toMatchObject({connected: true, openCount: 1})
        ws.receive({type: 'open', data: {fd: 12}})
        await flush()
        expect(socketFd()).toBe('12')
    })

    it('断开 3 秒后重连；主动关闭后不再重连', () => {
        vi.useFakeTimers()
        connectSocket('tk')
        latest().open()
        latest().drop()
        expect(socketState.connected).toBe(false)
        vi.advanceTimersByTime(3000)
        expect(FakeSocket.instances).toHaveLength(2)

        latest().drop()
        closeSocket()
        vi.advanceTimersByTime(3000)
        expect(FakeSocket.instances).toHaveLength(2)
    })

    it('连接后调用 opened 钩子', () => {
        const opened = vi.fn()
        configureSocket({opened})
        connectSocket('tk')
        latest().open()
        expect(opened).toHaveBeenCalledOnce()
    })

    it('收到 No member 立即停止重连并通知 authExpired，后续 onclose 不再重连', () => {
        vi.useFakeTimers()
        const authExpired = vi.fn()
        const all = vi.fn()
        configureSocket({authExpired})
        const off = onSocketMessage(all)

        connectSocket('old-3des')
        const ws = latest()
        ws.open()
        ws.receive({type: 'error', data: {error: 'No member'}})
        ws.drop()
        vi.advanceTimersByTime(30_000)

        expect(socketState.connected).toBe(false)
        expect(ws.readyState).toBe(3)
        expect(FakeSocket.instances).toHaveLength(1)
        expect(authExpired).toHaveBeenCalledOnce()
        expect(all).not.toHaveBeenCalled()

        // 3 秒内再次连接收到 No member 不被去重窗口吞掉
        connectSocket('old-3des-2')
        latest().open()
        latest().receive({type: 'error', data: {error: 'No member'}})
        vi.advanceTimersByTime(30_000)
        expect(FakeSocket.instances).toHaveLength(2)
        expect(authExpired).toHaveBeenCalledTimes(2)
        off()
    })

    it('普通 error 消息不误杀连接，断线仍正常重连', async () => {
        vi.useFakeTimers()
        const authExpired = vi.fn()
        const all = vi.fn()
        configureSocket({authExpired})
        const off = onSocketMessage(all)

        connectSocket('tk')
        const ws = latest()
        ws.open()
        ws.receive({type: 'error', data: {error: 'Rate limit'}})
        await Promise.resolve()
        await Promise.resolve()

        expect(authExpired).not.toHaveBeenCalled()
        expect(socketState.connected).toBe(true)
        expect(all).toHaveBeenCalledWith({type: 'error', data: {error: 'Rate limit'}})

        ws.drop()
        vi.advanceTimersByTime(3000)
        expect(FakeSocket.instances).toHaveLength(2)
        off()
    })
})

describe('消息', () => {
    it('按类型分发，同时广播给全部订阅方；带 msgId 的自动回执', async () => {
        connectSocket('tk')
        const ws = latest()
        ws.open()
        const report = vi.fn()
        const all = vi.fn()
        const off = onSocket('report', report)
        onSocketMessage(all)
        ws.receive({type: 'report', action: 'unreadUpdate', msgId: 'm1'})
        await flush()
        expect(report).toHaveBeenCalledWith({type: 'report', action: 'unreadUpdate', msgId: 'm1'})
        expect(all).toHaveBeenCalledOnce()
        expect(ws.sent).toContainEqual({type: 'receipt', msgId: 'm1'})
        off()
    })

    it('3 秒内完全相同的消息丢弃', async () => {
        connectSocket('tk')
        const all = vi.fn()
        const off = onSocketMessage(all)
        latest().receive({type: 'report', action: 'x'})
        latest().receive({type: 'report', action: 'x'})
        await flush()
        expect(all).toHaveBeenCalledOnce()
        off()
    })

    it('替换 {{RemoteURL}} 占位，经过 decode 钩子', async () => {
        configureSocket({decode: message => ({...message, decoded: true})})
        connectSocket('tk')
        const all = vi.fn()
        const off = onSocketMessage(all)
        latest().receive({type: 'dialog', data: {text: '<img src="{{RemoteURL}}a.png">'}})
        await flush()
        expect(all).toHaveBeenCalledWith({type: 'dialog', decoded: true, data: {text: '<img src="http://localhost:3000/a.png">'}})
        off()
    })
})

describe('回执请求', () => {
    it('收到回执时完成', async () => {
        connectSocket('tk')
        const ws = latest()
        ws.open()
        const promise = requestSocket('handshake')
        const {msgId} = ws.sent.at(-1) as {msgId: string}
        expect(msgId).toMatch(/^handshake_/)
        ws.receive({type: 'receipt', msgId, body: 'ok'})
        expect(await promise).toBe('ok')
    })

    it('未连接、超时或断开时失败', async () => {
        await expect(requestSocket('handshake')).rejects.toThrow('Socket not connected')

        vi.useFakeTimers()
        connectSocket('tk')
        latest().open()
        const timeout = requestSocket('handshake', undefined, 1000)
        vi.advanceTimersByTime(1000)
        await expect(timeout).rejects.toThrow('Socket receipt timeout')

        const dropped = requestSocket('handshake')
        latest().drop()
        await expect(dropped).rejects.toThrow('Socket closed')
    })
})
