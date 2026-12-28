/**
 * WebSocket 实时服务
 *
 * - 登录后 connectSocket(token)，断开或出错 3 秒后自动重连（只认最新一次连接），退出登录 closeSocket()
 * - 收到的消息按 type 分发给 onSocket 订阅方；onSocketMessage 订阅全部消息
 * - 各领域通过声明合并登记自己的消息类型：
 *
 *     declare module '@/realtime/socket' {
 *         interface SocketMessages {
 *             report: {action: string}
 *         }
 *     }
 */
import {shallowReactive} from 'vue'
import {languageName} from '@/i18n'
import {env} from '@/platform/env'
import {apiUrl} from '@/platform/url'

/** type → 消息里除 type、msgId 之外的字段 */
export interface SocketMessages {
    open: {data: {fd: number | string}}
    receipt: {body?: unknown}
}

export type SocketType = keyof SocketMessages & string

export type SocketMessage<K extends SocketType = SocketType> = {type: K, msgId?: string} & SocketMessages[K]

/** 未登记类型的消息也会分发给 onSocketMessage */
export interface RawSocketMessage {
    type: string
    msgId?: string
    [key: string]: unknown
}

export interface SocketHooks {
    /** 连接建立后（端到端加密：发送本地公钥） */
    opened(): void | Promise<void>
    /** 解析后的原始消息先经过这里（端到端加密：解密 type=encrypt 的消息） */
    decode(message: RawSocketMessage): RawSocketMessage | Promise<RawSocketMessage>
    /** 服务端拒绝连接鉴权（如 No member），已停止重连 */
    authExpired(): void
}

const hooks: SocketHooks = {
    opened: () => {},
    decode: message => message,
    authExpired: () => {},
}

export function configureSocket(partial: Partial<SocketHooks>): void {
    Object.assign(hooks, partial)
}

const RECONNECT_DELAY = 3000
const REPEAT_WINDOW = 3000
const RECEIPT_TIMEOUT = 6000
// 这些类型由服务端主动推送且不需要回执
const NO_RECEIPT_TYPES = new Set(['open', 'receipt', 'line', 'msgStream', 'operation', 'e2e_reset'])

/** 连接状态，界面可直接用于显示"连接中断" */
export const socketState = shallowReactive({
    connected: false,
    /** 每次连接成功加一，用来在重连后刷新数据 */
    openCount: 0,
})

let socket: WebSocket | null = null
let generation = 0
let reconnectTimer: ReturnType<typeof setTimeout> | undefined
let fd = ''
let lastData = ''
let lastTime = 0

interface PendingReceipt {
    resolve(body: unknown): void
    reject(error: Error): void
    timer: ReturnType<typeof setTimeout>
}

const receipts = new Map<string, PendingReceipt>()
const typeHandlers = new Map<string, Set<(message: never) => void>>()
const messageHandlers = new Set<(message: RawSocketMessage) => void>()

/** 当前连接号，接口请求头 fd 用 */
export function socketFd(): string {
    return fd
}

function socketUrl(token: string): string {
    const url = new URL(apiUrl('../ws'))
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    url.search = new URLSearchParams({action: 'web', token, language: languageName, platform: env.platform}).toString()
    return url.href
}

// 富文本里的 {{RemoteURL}} 占位换成服务器地址
function replaceRemoteUrl(value: unknown, remote: string): unknown {
    if (typeof value === 'string') {
        return value.replaceAll('{{RemoteURL}}', remote)
    }
    if (Array.isArray(value)) {
        return value.map(item => replaceRemoteUrl(item, remote))
    }
    if (value !== null && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceRemoteUrl(item, remote)]))
    }
    return value
}

function rejectReceipts(reason: string) {
    for (const [msgId, pending] of receipts) {
        clearTimeout(pending.timer)
        pending.reject(new Error(reason))
        receipts.delete(msgId)
    }
}

let dispatching = false

/** 是否正在同步分发推送（订阅方同步执行的部分），多窗口同步据此不转发推送带来的写入 */
export function isSocketDispatching(): boolean {
    return dispatching
}

function dispatch(message: RawSocketMessage) {
    dispatching = true
    try {
        for (const handler of typeHandlers.get(message.type) ?? []) {
            handler(message as never)
        }
        for (const handler of messageHandlers) {
            handler(message)
        }
    } finally {
        dispatching = false
    }
}

function isAuthExpiredMessage(message: RawSocketMessage): boolean {
    if (message.type !== 'error') {
        return false
    }
    const data = message['data']
    return data !== null && typeof data === 'object' && (data as {error?: unknown}).error === 'No member'
}

function stopForAuthExpired(): void {
    lastData = ''
    lastTime = 0
    closeSocket()
    hooks.authExpired()
}

async function handleData(raw: string, current: number) {
    let parsed: unknown
    try {
        parsed = JSON.parse(raw)
    } catch {
        return
    }
    if (parsed === null || typeof parsed !== 'object' || typeof (parsed as RawSocketMessage).type !== 'string') {
        return
    }
    if (isAuthExpiredMessage(parsed as RawSocketMessage)) {
        stopForAuthExpired()
        return
    }

    // 服务端偶尔会在短时间内重复推送同一条消息
    const now = Date.now()
    if (raw === lastData && now - lastTime < REPEAT_WINDOW) {
        return
    }
    lastData = raw
    lastTime = now

    const decoded = await hooks.decode(parsed as RawSocketMessage)
    if (current !== generation) {
        return
    }
    const message = replaceRemoteUrl(decoded, apiUrl('../')) as RawSocketMessage
    if (isAuthExpiredMessage(message)) {
        stopForAuthExpired()
        return
    }

    if (message.type === 'open') {
        fd = String((message as SocketMessage<'open'>).data.fd)
    } else if (message.type === 'receipt' && message.msgId) {
        const pending = receipts.get(message.msgId)
        if (pending) {
            clearTimeout(pending.timer)
            receipts.delete(message.msgId)
            pending.resolve(message['body'])
        }
    } else if (message.msgId && !NO_RECEIPT_TYPES.has(message.type)) {
        sendSocket('receipt', undefined, message.msgId)
    }
    dispatch(message)
}

function scheduleReconnect(token: string, current: number) {
    clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => {
        if (current === generation) {
            connectSocket(token)
        }
    }, RECONNECT_DELAY)
}

/**
 * 建立连接（已有连接会先断开）
 */
export function connectSocket(token: string): void {
    closeSocket()
    const current = ++generation
    const ws = new WebSocket(socketUrl(token))
    socket = ws

    ws.onopen = () => {
        if (current !== generation) {
            return
        }
        socketState.connected = true
        socketState.openCount++
        Promise.resolve(hooks.opened()).catch(error => console.warn('[socket]', error))
    }
    ws.onmessage = event => {
        if (current === generation && typeof event.data === 'string') {
            handleData(event.data, current).catch(error => console.warn('[socket]', error))
        }
    }
    const lost = () => {
        if (current !== generation) {
            return
        }
        socket = null
        fd = ''
        socketState.connected = false
        rejectReceipts('Socket closed')
        scheduleReconnect(token, current)
    }
    ws.onclose = lost
    ws.onerror = lost
}

/**
 * 断开连接，不再重连
 */
export function closeSocket(): void {
    generation++
    clearTimeout(reconnectTimer)
    rejectReceipts('Socket closed')
    if (socket) {
        socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null
        socket.close()
        socket = null
    }
    fd = ''
    socketState.connected = false
}

/**
 * 发送消息，未连接时返回 false
 */
export function sendSocket(type: string, data?: unknown, msgId?: string): boolean {
    if (socket?.readyState !== WebSocket.OPEN) {
        return false
    }
    try {
        socket.send(JSON.stringify({type, msgId, data}))
        return true
    } catch {
        return false
    }
}

/**
 * 发送消息并等待服务端回执，返回回执内容；未连接、断开或超时则失败
 */
export function requestSocket(type: string, data?: unknown, timeout = RECEIPT_TIMEOUT): Promise<unknown> {
    const msgId = `${type}_${Math.random().toString(36).slice(2, 8)}`
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            receipts.delete(msgId)
            reject(new Error('Socket receipt timeout'))
        }, timeout)
        receipts.set(msgId, {resolve, reject, timer})
        if (!sendSocket(type, data, msgId)) {
            clearTimeout(timer)
            receipts.delete(msgId)
            reject(new Error('Socket not connected'))
        }
    })
}

export function onSocket<K extends SocketType>(type: K, handler: (message: SocketMessage<K>) => void): () => void {
    let handlers = typeHandlers.get(type)
    if (!handlers) {
        handlers = new Set()
        typeHandlers.set(type, handlers)
    }
    const set = handlers
    set.add(handler)
    return () => set.delete(handler)
}

export function onSocketMessage(handler: (message: RawSocketMessage) => void): () => void {
    messageHandlers.add(handler)
    return () => messageHandlers.delete(handler)
}
