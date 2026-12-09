/**
 * 接口请求核心：统一请求头、ret/msg/data 解析、错误与重试
 *
 * 领域模块（如 api/users.ts）在此基础上写带类型的请求函数，组件不直接调用 request。
 * 依赖业务状态的处理（身份、加密、补填资料、全局提示等）通过 configureApi 注册，
 * 这样请求层不反向依赖 store。
 */
import {$L, languageName} from '@/i18n'
import {env} from '@/platform/env'
import {apiUrl, hasServer} from '@/platform/url'
import {serializeDates} from './dates'
import {E2E_EXPIRED_RET} from './e2e'
import {serializeQuery} from './query'

export type ApiData = Record<string, unknown>

export interface ApiResult<T = unknown> {
    ret: number
    msg: string
    data: T
}

export interface ApiResponse<T> {
    data: T
    msg: string
}

export interface ApiOptions {
    method?: 'get' | 'post'
    data?: ApiData
    headers?: Record<string, string>
    /** 毫秒，默认 30 秒 */
    timeout?: number
    /** 取消请求 */
    signal?: AbortSignal
    /** 显示全局加载圈；数字表示延迟多少毫秒才显示 */
    spinner?: boolean | number
    /** 端到端加密，不传时按接口自动判断 */
    encrypt?: boolean
    /** ret=-1 时弹登录失效框，默认 true */
    checkAuth?: boolean
    /** 用这个令牌（Authorization: Bearer）代替登录身份，如应用令牌；ret=-1 只说明它失效，不当作登录失效 */
    bearer?: string
    /** ret=-2 / -3 时弹框补填昵称 / 联系电话并重发，默认 true */
    checkProfile?: boolean
    /** 网络异常时弹全局提示，默认 true */
    checkNetwork?: boolean
    /** 负责人视角下自动附加 department_owner_ids，默认 true */
    departmentOwner?: boolean
}

/** 发送前的请求，prepare 钩子可以改写 */
export interface ApiRequest {
    /** 接口路径，如 'users/info' */
    path: string
    method: 'get' | 'post'
    data: ApiData
    headers: Record<string, string>
    options: ApiOptions
}

/** 本地错误码（服务端 ret 之外） */
export const API_NETWORK_ERROR = -1001
export const API_ABORTED = -1002

export class ApiError<T = unknown> extends Error {
    readonly ret: number
    readonly data: T
    /** 已由全局处理（登录失效框、网络异常提示），调用方不要再提示 */
    readonly handled: boolean

    constructor(ret: number, msg: string, data: T, handled = false) {
        super(msg)
        this.name = 'ApiError'
        this.ret = ret
        this.data = data
        this.handled = handled
    }
}

export type ProfileField = 'nickname' | 'tel'

export interface ApiHooks {
    /** 身份相关请求头：token、fd（WebSocket 连接号）、会议分享的 sharekey */
    authHeaders(): Record<string, string>
    /** 发送前改写请求：端到端加密、负责人视角参数 */
    prepare(request: ApiRequest): void | Promise<void>
    /** 解析返回前处理：端到端解密 */
    decode(result: ApiResult, request: ApiRequest): ApiResult | Promise<ApiResult>
    /** ret=-4099：加密会话失效，清理本地会话后由 client 自动重发一次 */
    e2eExpired(request: ApiRequest): void
    /** ret=-1：身份失效 */
    authExpired(msg: string, notify: boolean): void
    /** ret=-2 / -3：补填资料，resolve 后自动重发，reject 的原因作为错误信息 */
    completeProfile(field: ProfileField): Promise<void>
    /** -4001 ~ -4004：项目 / 任务 / 会话已不存在，或子任务需要刷新 */
    resourceGone(ret: number, data: ApiData): void
    /** 网络异常（重试后仍失败） */
    networkError(): void
    showSpinner(delay: number): void
    hideSpinner(): void
}

const hooks: ApiHooks = {
    authHeaders: () => ({}),
    prepare: () => {},
    decode: result => result,
    e2eExpired: () => {},
    authExpired: () => {},
    completeProfile: () => Promise.reject(),
    resourceGone: () => {},
    networkError: () => {},
    showSpinner: () => {},
    hideSpinner: () => {},
}

export function configureApi(partial: Partial<ApiHooks>): void {
    Object.assign(hooks, partial)
}

const DEFAULT_TIMEOUT = 30_000
const NETWORK_RETRY_DELAY = 1000
const RESOURCE_GONE = new Set([-4001, -4002, -4003, -4004])

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function errorMessage(reason: unknown, fallback: string): string {
    if (reason instanceof Error) {
        return reason.message || fallback
    }
    return typeof reason === 'string' && reason ? reason : fallback
}

/**
 * 发出一次 HTTP 请求，返回解析后的 JSON
 * 网络失败（含超时）抛 API_NETWORK_ERROR，主动取消抛 API_ABORTED
 */
async function send(request: ApiRequest): Promise<unknown> {
    const {method, data, headers, options} = request
    let url = apiUrl(request.path)
    let body: string | undefined
    if (method === 'get') {
        const query = serializeQuery({...data, _nocache: Date.now()})
        url += (url.includes('?') ? '&' : '?') + query
    } else {
        body = JSON.stringify(data)
    }

    const controller = new AbortController()
    let timedOut = false
    const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
    }, options.timeout ?? DEFAULT_TIMEOUT)
    const abort = () => controller.abort()
    if (options.signal?.aborted) {
        abort()
    }
    options.signal?.addEventListener('abort', abort, {once: true})

    try {
        const response = await fetch(url, {method: method.toUpperCase(), headers, body, signal: controller.signal})
        if (!response.ok) {
            throw new ApiError(-1, $L('请求失败，请稍后重试。'), {})
        }
        try {
            return await response.json()
        } catch {
            throw new ApiError(-1, $L('请求失败，请稍后重试。'), {})
        }
    } catch (error) {
        if (error instanceof ApiError) {
            throw error
        }
        if (controller.signal.aborted && !timedOut) {
            throw new ApiError(API_ABORTED, '', {}, true)
        }
        throw new ApiError(API_NETWORK_ERROR, $L('网络异常，请稍后重试。'), {})
    } finally {
        clearTimeout(timer)
        options.signal?.removeEventListener('abort', abort)
    }
}

/** 接口的公共请求头：语言、版本、平台与身份（App 原生上传等不经这里发的请求也要带） */
export function apiHeaders(): Record<string, string> {
    return {...baseHeaders(), ...hooks.authHeaders()}
}

function baseHeaders(): Record<string, string> {
    return {
        language: languageName,
        version: window.systemInfo.version,
        platform: env.platform,
    }
}

async function requestInternal<T = unknown>(path: string, options: ApiOptions, e2eRetried: boolean): Promise<ApiResponse<T>> {
    // 完整地址（如设置服务器时校验新地址）不依赖已保存的服务器
    if (!hasServer() && !/^https?:\/\//i.test(path)) {
        throw new ApiError(-1, 'No server address', {})
    }

    const originalMethod = options.method ?? 'get'
    const req: ApiRequest = {
        path,
        method: originalMethod,
        data: serializeDates({...options.data}),
        headers: {
            'Content-Type': 'application/json',
            ...options.bearer ? {...baseHeaders(), Authorization: `Bearer ${options.bearer}`} : apiHeaders(),
            ...options.headers,
        },
        options,
    }
    await hooks.prepare(req)

    const spinner = options.spinner === true ? 0 : (options.spinner || -1)
    if (spinner >= 0) {
        hooks.showSpinner(spinner)
    }
    let raw: unknown
    try {
        raw = await send(req)
    } catch (error) {
        if (!(error instanceof ApiError) || error.ret !== API_NETWORK_ERROR) {
            throw error
        }
        // 网络异常：原始非 POST 请求等 1 秒重试一次（加密可能把 GET 改为 POST，仍按原语义重试）
        if (originalMethod !== 'post') {
            await new Promise(resolve => setTimeout(resolve, NETWORK_RETRY_DELAY))
            try {
                raw = await send(req)
            } catch (retryError) {
                if (!(retryError instanceof ApiError) || retryError.ret !== API_NETWORK_ERROR) {
                    throw retryError
                }
            }
        }
        if (raw === undefined) {
            if (options.checkNetwork === false) {
                throw error
            }
            hooks.networkError()
            throw new ApiError(API_NETWORK_ERROR, error.message, {}, true)
        }
    } finally {
        if (spinner >= 0) {
            hooks.hideSpinner()
        }
    }

    if (!isPlainObject(raw)) {
        throw new ApiError(-1, $L('返回参数错误'), {})
    }
    const {ret, msg, data} = await hooks.decode(raw as unknown as ApiResult, req)

    if (ret === E2E_EXPIRED_RET && !e2eRetried) {
        hooks.e2eExpired(req)
        return requestInternal<T>(path, options, true)
    }
    if (ret === 1) {
        return {data: data as T, msg}
    }
    if (ret === -1 && options.bearer) {
        throw new ApiError(ret, msg, data)
    }
    if (ret === -1) {
        const notify = options.checkAuth !== false
        hooks.authExpired(msg || $L('请登录后继续...'), notify)
        throw new ApiError(ret, msg, data, notify)
    }
    if ((ret === -2 || ret === -3) && options.checkProfile !== false) {
        const field: ProfileField = ret === -2 ? 'nickname' : 'tel'
        try {
            await hooks.completeProfile(field)
        } catch (reason) {
            throw new ApiError(-1, errorMessage(reason, field === 'nickname' ? $L('请设置昵称') : $L('请设置联系电话')), data)
        }
        return requestInternal<T>(path, options, false)
    }
    if (RESOURCE_GONE.has(ret) && isPlainObject(data)) {
        hooks.resourceGone(ret, data)
    }
    throw new ApiError(ret, msg || $L('未知错误'), data)
}

/**
 * 请求接口
 * 成功（ret=1）返回 {data, msg}；其他情况抛 ApiError
 */
export function request<T = unknown>(path: string, options: ApiOptions = {}): Promise<ApiResponse<T>> {
    return requestInternal<T>(path, options, false)
}

export function get<T = unknown>(path: string, data?: ApiData, options?: Omit<ApiOptions, 'method' | 'data'>): Promise<ApiResponse<T>> {
    return request<T>(path, {...options, method: 'get', data})
}

export function post<T = unknown>(path: string, data?: ApiData, options?: Omit<ApiOptions, 'method' | 'data'>): Promise<ApiResponse<T>> {
    return request<T>(path, {...options, method: 'post', data})
}
