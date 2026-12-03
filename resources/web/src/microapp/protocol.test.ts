import {afterEach, describe, expect, it, vi} from 'vitest'
import {createHostSession, HostError, type Envelope, type HostMethods} from './protocol'

const WELCOME = {appid: 'okr', key: 'main', token: 'dta_x', token_expired_at: 1, env: {}, state: {}, capabilities: ['echo']}

function setup(methods: HostMethods = {}, welcome: () => Promise<typeof WELCOME> = () => Promise.resolve(WELCOME)) {
    const sent: Envelope[] = []
    const onReady = vi.fn()
    const onError = vi.fn()
    const session = createHostSession({send: message => sent.push(message), welcome, methods, onReady, onError, callbackTimeout: 1000})
    return {session, sent, onReady, onError}
}

const flush = () => new Promise(resolve => setTimeout(resolve))

afterEach(() => {
    vi.useRealTimers()
})

describe('createHostSession', () => {
    it('hello 后回 welcome，非信封的消息忽略', async () => {
        const {session, sent, onReady} = setup()
        session.receive({kind: 'hello'})
        session.receive({dootask: 1, kind: 'hello'})
        expect(sent).toHaveLength(0)
        session.receive({dootask: 2, kind: 'hello', sdk: '2.0.0'})
        await flush()
        expect(sent).toEqual([{dootask: 2, kind: 'welcome', protocol: 2, ...WELCOME}])
        expect(session.ready).toBe(true)
        expect(onReady).toHaveBeenCalledOnce()
    })

    it('组装 welcome 失败时不回，交给 onError', async () => {
        const {session, sent, onError} = setup({}, () => Promise.reject(new Error('no token')))
        session.receive({dootask: 2, kind: 'hello'})
        await flush()
        expect(sent).toHaveLength(0)
        expect(onError).toHaveBeenCalledOnce()
        expect(session.ready).toBe(false)
    })

    it('握手前、方法不存在时回 unsupported', async () => {
        const {session, sent} = setup({echo: (value: unknown) => value})
        session.receive({dootask: 2, kind: 'call', id: 'c1', method: 'echo', args: [1]})
        await flush()
        session.receive({dootask: 2, kind: 'hello'})
        await flush()
        session.receive({dootask: 2, kind: 'call', id: 'c2', method: 'toString'})
        await flush()
        expect(sent.filter(item => item.kind === 'result').map(item => [item.id, (item.error as {code: string}).code])).toEqual([['c1', 'unsupported'], ['c2', 'unsupported']])
    })

    it('调用返回值或错误（HostError 原样，其他转 api_error）', async () => {
        const {session, sent} = setup({
            echo: (value: unknown) => ({value}),
            denied: () => {
                throw new HostError('permission_denied', 'no', {path: 'x'})
            },
            broken: () => Promise.reject(new Error('boom')),
        })
        session.receive({dootask: 2, kind: 'hello'})
        await flush()
        session.receive({dootask: 2, kind: 'call', id: 1, method: 'echo', args: ['a']})
        session.receive({dootask: 2, kind: 'call', id: 2, method: 'denied'})
        session.receive({dootask: 2, kind: 'call', id: 3, method: 'broken'})
        await flush()
        const results = sent.filter(item => item.kind === 'result').sort((a, b) => Number(a.id) - Number(b.id))
        expect(results).toEqual([
            {dootask: 2, kind: 'result', id: 1, value: {value: 'a'}},
            {dootask: 2, kind: 'result', id: 2, error: {code: 'permission_denied', message: 'no', data: {path: 'x'}}},
            {dootask: 2, kind: 'result', id: 3, error: {code: 'api_error', message: 'boom'}},
        ])
    })

    it('参数里的 {__fn} 换成调回应用的函数，按 callback_result 结束', async () => {
        let callback: ((value: unknown) => Promise<unknown>) | undefined
        const {session, sent} = setup({
            listen: (options: {onPick: (value: unknown) => Promise<unknown>}) => {
                callback = options.onPick
            },
        })
        session.receive({dootask: 2, kind: 'hello'})
        await flush()
        session.receive({dootask: 2, kind: 'call', id: 1, method: 'listen', args: [{onPick: {__fn: 'f1'}}]})
        await flush()
        const pending = callback!({users: [1]})
        const call = sent.find(item => item.kind === 'callback')!
        expect(call).toMatchObject({fn: 'f1', args: [{users: [1]}]})
        session.receive({dootask: 2, kind: 'callback_result', id: call.id, value: false})
        await expect(pending).resolves.toBe(false)
    })

    it('回调超时抛 timeout；重新握手时等待中的回调取消', async () => {
        vi.useFakeTimers()
        let callback: (() => Promise<unknown>) | undefined
        const {session} = setup({
            listen: (fn: () => Promise<unknown>) => {
                callback = fn
            },
        })
        session.receive({dootask: 2, kind: 'hello'})
        await vi.advanceTimersByTimeAsync(0)
        session.receive({dootask: 2, kind: 'call', id: 1, method: 'listen', args: [{__fn: 'f1'}]})
        await vi.advanceTimersByTimeAsync(0)
        const timeout = callback!()
        const timeoutCheck = expect(timeout).rejects.toMatchObject({code: 'timeout'})
        await vi.advanceTimersByTimeAsync(1000)
        await timeoutCheck
        const reset = callback!()
        session.receive({dootask: 2, kind: 'hello'})
        await expect(reset).rejects.toMatchObject({code: 'cancelled'})
    })

    it('ask 推送带 id 的事件，按 reply 结束；没握手时直接 undefined', async () => {
        const {session, sent} = setup()
        await expect(session.ask('before_close')).resolves.toBeUndefined()
        session.receive({dootask: 2, kind: 'hello'})
        await flush()
        const answer = session.ask('before_close')
        const event = sent.find(item => item.kind === 'event')!
        expect(event).toMatchObject({name: 'before_close'})
        session.receive({dootask: 2, kind: 'reply', id: event.id, value: false})
        await expect(answer).resolves.toBe(false)
    })

    it('ask 超过 2 秒没回复按 undefined 结束，迟到的回复忽略', async () => {
        const {session, sent} = setup()
        session.receive({dootask: 2, kind: 'hello'})
        await flush()
        vi.useFakeTimers()
        const answer = session.ask('before_close')
        const event = sent.find(item => item.kind === 'event')!
        vi.advanceTimersByTime(2000)
        await expect(answer).resolves.toBeUndefined()
        session.receive({dootask: 2, kind: 'reply', id: event.id, value: false})
    })

    it('结束后不再发送，等待中的事件回复为 undefined', async () => {
        const {session, sent} = setup()
        session.receive({dootask: 2, kind: 'hello'})
        await flush()
        const answer = session.ask('before_close')
        session.dispose()
        await expect(answer).resolves.toBeUndefined()
        const count = sent.length
        session.emit('theme', 'dark')
        session.receive({dootask: 2, kind: 'hello'})
        await flush()
        expect(sent).toHaveLength(count)
    })
})
