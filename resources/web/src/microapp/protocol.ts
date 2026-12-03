/**
 * 应用接入协议（第 2 版）的宿主端会话：信封、握手、调用、事件、回调，见 docs/microapp-window/contract.md 第 6 节
 * - 和通道无关：frame（iframe postMessage）、electron / app（注入）、bridge 都用它，通道只负责把信封送到对面
 * - 应用发 hello 后回 welcome；应用页面在窗口里刷新、跳转后会再发 hello，会话重新开始
 * - 参数里的函数是 `{__fn: id}`，换成调回应用的函数（callback / callback_result）
 * - 需要应用回复的事件（before_close）带 id，应用用 reply 回复；最多等 askTimeout，超时按没回复（undefined）
 */

export const PROTOCOL_VERSION = 2

export type HostErrorCode
    = | 'unsupported'
        | 'cancelled'
        | 'permission_denied'
        | 'api_error'
        | 'invalid_args'
        | 'timeout'
        | 'version_mismatch'
        | 'auth_failed'

/** 交给应用的错误（第 6.4 节） */
export class HostError extends Error {
    constructor(readonly code: HostErrorCode, message = '', readonly data?: unknown) {
        super(message || code)
        this.name = 'HostError'
    }
}

export type EnvelopeKind = 'hello' | 'welcome' | 'call' | 'result' | 'event' | 'reply' | 'callback' | 'callback_result'

export interface Envelope {
    dootask: typeof PROTOCOL_VERSION
    kind: EnvelopeKind
    [key: string]: unknown
}

/** welcome 里除协议版本以外的内容 */
export interface WelcomePayload {
    appid: string
    key: string
    token: string
    /** 令牌过期时间（毫秒时间戳） */
    token_expired_at: number
    env: Record<string, unknown>
    state: Record<string, unknown>
    capabilities: string[]
}

// 宿主方法的参数由各方法自己校验，这里只能是宽松的函数类型
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type HostMethod = (...args: any[]) => unknown

export type HostMethods = Record<string, HostMethod>

export interface HostSessionOptions {
    send: (message: Envelope) => void
    /** 收到 hello 后组装 welcome；失败时不回 welcome，交给 onError（窗口显示加载失败） */
    welcome: (sdk: string) => WelcomePayload | Promise<WelcomePayload>
    methods: HostMethods
    /** welcome 发出后 */
    onReady?: () => void
    onError?: (error: unknown) => void
    /** 等回调结果的超时（毫秒），默认 30 秒 */
    callbackTimeout?: number
    /** 等事件回复的超时（毫秒），默认 2 秒（contract 第 4.5.2 节） */
    askTimeout?: number
}

export interface HostSession {
    /** 交给会话一条通道收到的消息（非信封的忽略） */
    receive: (message: unknown) => void
    /** 已握手 */
    readonly ready: boolean
    /** 推送事件 */
    emit: (name: string, data?: unknown) => void
    /** 推送需要应用回复的事件；没握手、超时、重新握手、会话结束时为 undefined */
    ask: (name: string, data?: unknown) => Promise<unknown>
    dispose: () => void
}

interface Pending {
    resolve: (value: unknown) => void
    reject: (error: unknown) => void
    timer?: ReturnType<typeof setTimeout>
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function isEnvelope(value: unknown): value is Envelope {
    return isRecord(value) && value.dootask === PROTOCOL_VERSION && typeof value.kind === 'string'
}

/** 结果要能跨通道传：去掉函数、代理等 */
function plain(value: unknown): unknown {
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value)) as unknown
}

/** 错误转成第 6.4 节的格式 */
export function toErrorPayload(error: unknown): {code: HostErrorCode, message: string, data?: unknown} {
    if (error instanceof HostError) {
        return {code: error.code, message: error.message, ...error.data === undefined ? {} : {data: plain(error.data)}}
    }
    return {code: 'api_error', message: error instanceof Error ? error.message : String(error ?? '')}
}

function fromErrorPayload(raw: unknown): HostError {
    const error = isRecord(raw) ? raw : {}
    const code = typeof error.code === 'string' ? error.code as HostErrorCode : 'api_error'
    return new HostError(code, typeof error.message === 'string' ? error.message : '', error.data)
}

export function createHostSession(options: HostSessionOptions): HostSession {
    const callbackTimeout = options.callbackTimeout ?? 30000
    const askTimeout = options.askTimeout ?? 2000
    const callbacks = new Map<string, Pending>()
    const asks = new Map<string, Pending>()
    let ready = false
    let disposed = false
    let generation = 0
    let seq = 0

    function send(kind: EnvelopeKind, body: Record<string, unknown>) {
        if (!disposed) {
            options.send({dootask: PROTOCOL_VERSION, kind, ...body})
        }
    }

    function nextId(prefix: string): string {
        seq += 1
        return `${prefix}_${seq}`
    }

    /** 结束等待中的回调和事件回复（重新握手、会话结束） */
    function settleAll() {
        callbacks.forEach(pending => {
            clearTimeout(pending.timer)
            pending.reject(new HostError('cancelled', 'session reset'))
        })
        callbacks.clear()
        asks.forEach(pending => {
            clearTimeout(pending.timer)
            pending.resolve(undefined)
        })
        asks.clear()
    }

    /** 参数里的 {__fn: id} 换成调回应用的函数 */
    function revive(value: unknown): unknown {
        if (Array.isArray(value)) {
            return value.map(revive)
        }
        if (!isRecord(value)) {
            return value
        }
        if (typeof value.__fn === 'string') {
            const fn = value.__fn
            return (...args: unknown[]) => new Promise((resolve, reject) => {
                const id = nextId('cb')
                const timer = setTimeout(() => {
                    callbacks.delete(id)
                    reject(new HostError('timeout', 'callback timeout'))
                }, callbackTimeout)
                callbacks.set(id, {resolve, reject, timer})
                send('callback', {fn, id, args: plain(args)})
            })
        }
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, revive(item)]))
    }

    async function onHello(message: Envelope) {
        settleAll()
        ready = false
        const current = ++generation
        try {
            const payload = await options.welcome(typeof message.sdk === 'string' ? message.sdk : '')
            if (disposed || current !== generation) {
                return
            }
            send('welcome', {protocol: PROTOCOL_VERSION, ...plain(payload) as WelcomePayload})
            ready = true
            options.onReady?.()
        } catch (error) {
            if (!disposed && current === generation) {
                options.onError?.(error)
            }
        }
    }

    async function onCall(message: Envelope) {
        const id = message.id
        if (typeof id !== 'string' && typeof id !== 'number') {
            return
        }
        const method = typeof message.method === 'string' && Object.hasOwn(options.methods, message.method) ? options.methods[message.method] : undefined
        if (!ready || !method) {
            send('result', {id, error: toErrorPayload(new HostError('unsupported', `${String(message.method)} is not supported`))})
            return
        }
        const current = generation
        try {
            const args = Array.isArray(message.args) ? message.args.map(revive) : []
            const value = await method(...args)
            if (current === generation) {
                send('result', {id, value: plain(value)})
            }
        } catch (error) {
            if (current === generation) {
                send('result', {id, error: toErrorPayload(error)})
            }
        }
    }

    function settle(map: Map<string, Pending>, message: Envelope, rejectOnError: boolean) {
        const id = String(message.id)
        const pending = map.get(id)
        if (!pending) {
            return
        }
        map.delete(id)
        clearTimeout(pending.timer)
        if (rejectOnError && message.error !== undefined) {
            pending.reject(fromErrorPayload(message.error))
        } else {
            pending.resolve(message.value)
        }
    }

    return {
        receive(message) {
            if (disposed || !isEnvelope(message)) {
                return
            }
            switch (message.kind) {
                case 'hello':
                    void onHello(message)
                    break
                case 'call':
                    void onCall(message)
                    break
                case 'callback_result':
                    settle(callbacks, message, true)
                    break
                case 'reply':
                    settle(asks, message, false)
                    break
            }
        },
        get ready() {
            return ready
        },
        emit(name, data) {
            if (ready) {
                send('event', {name, data: plain(data)})
            }
        },
        ask(name, data) {
            if (!ready) {
                return Promise.resolve(undefined)
            }
            return new Promise(resolve => {
                const id = nextId('ev')
                const timer = setTimeout(() => {
                    asks.delete(id)
                    resolve(undefined)
                }, askTimeout)
                asks.set(id, {resolve, reject: resolve, timer})
                send('event', {name, id, data: plain(data)})
            })
        },
        dispose() {
            settleAll()
            disposed = true
            ready = false
        },
    }
}
