import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {API_ABORTED, API_NETWORK_ERROR, ApiError, configureApi, get, post} from './client'
import {E2E_EXPIRED_RET} from './e2e'

const fetchMock = vi.fn<typeof fetch>()

function json(body: unknown, status = 200) {
    return Promise.resolve(new Response(JSON.stringify(body), {status, headers: {'Content-Type': 'application/json'}}))
}

function lastCall() {
    const [url, init] = fetchMock.mock.calls.at(-1)!
    return {url: String(url), init: init!, headers: init!.headers as Record<string, string>}
}

async function rejection(promise: Promise<unknown>): Promise<ApiError> {
    try {
        await promise
    } catch (error) {
        return error as ApiError
    }
    throw new Error('expected rejection')
}

beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockReset()
})

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    configureApi({
        authHeaders: () => ({}),
        prepare: () => {},
        decode: result => result,
        e2eExpired: () => {},
        completeProfile: () => Promise.reject(),
        authExpired: () => {},
        resourceGone: () => {},
        networkError: () => {},
    })
})

describe('请求', () => {
    it('GET 参数拼到地址上，带统一请求头', async () => {
        configureApi({authHeaders: () => ({token: 't1'})})
        fetchMock.mockImplementation(() => json({ret: 1, msg: 'ok', data: {id: 1}}))
        const result = await get<{id: number}>('users/info', {id: 5})
        expect(result).toEqual({data: {id: 1}, msg: 'ok'})
        const {url, init, headers} = lastCall()
        expect(url).toMatch(/^http:\/\/localhost:3000\/api\/users\/info\?id=5&_nocache=\d+$/)
        expect(init.method).toBe('GET')
        expect(headers).toMatchObject({token: 't1', version: '1.0.0', platform: 'web'})
        expect(headers['language']).toBeTruthy()
    })

    it('POST 发 JSON，日期参数格式化', async () => {
        fetchMock.mockImplementation(() => json({ret: 1, msg: '', data: null}))
        await post('project/add', {name: 'a', at: new Date(2026, 0, 2, 3, 4, 5)})
        const {url, init} = lastCall()
        expect(url).toBe('http://localhost:3000/api/project/add')
        expect(init.method).toBe('POST')
        expect(JSON.parse(String(init.body))).toEqual({name: 'a', at: '2026-01-02 03:04:05'})
    })
})

describe('返回处理', () => {
    it('ret 非 1 抛 ApiError，带服务端信息和数据', async () => {
        fetchMock.mockImplementation(() => json({ret: 0, msg: '名称已存在', data: {field: 'name'}}))
        const error = await rejection(get('x'))
        expect(error).toBeInstanceOf(ApiError)
        expect(error).toMatchObject({ret: 0, message: '名称已存在', data: {field: 'name'}, handled: false})
    })

    it('ret=-1 交给身份失效处理，并标记为已处理', async () => {
        const authExpired = vi.fn()
        configureApi({authExpired})
        fetchMock.mockImplementation(() => json({ret: -1, msg: '请重新登录', data: {}}))
        expect(await rejection(get('x'))).toMatchObject({ret: -1, handled: true})
        expect(authExpired).toHaveBeenCalledWith('请重新登录', true)

        expect(await rejection(get('x', {}, {checkAuth: false}))).toMatchObject({ret: -1, handled: false})
        expect(authExpired).toHaveBeenLastCalledWith('请重新登录', false)
    })

    it('bearer 令牌代替登录身份，ret=-1 不当作登录失效', async () => {
        const authExpired = vi.fn()
        configureApi({authExpired, authHeaders: () => ({token: 't1', fd: '9'})})
        fetchMock.mockImplementation(() => json({ret: -1, msg: '令牌失效', data: {}}))
        expect(await rejection(get('x', {}, {bearer: 'dta_1'}))).toMatchObject({ret: -1, handled: false})
        expect(authExpired).not.toHaveBeenCalled()
        const {headers} = lastCall()
        expect(headers).toMatchObject({Authorization: 'Bearer dta_1', platform: 'web'})
        expect(headers['token']).toBeUndefined()
        expect(headers['fd']).toBeUndefined()
    })

    it('ret=-2 补填昵称后自动重发', async () => {
        const completeProfile = vi.fn(() => Promise.resolve())
        configureApi({completeProfile})
        fetchMock
            .mockImplementationOnce(() => json({ret: -2, msg: '', data: {}}))
            .mockImplementationOnce(() => json({ret: 1, msg: 'ok', data: 1}))
        expect(await get('x')).toEqual({data: 1, msg: 'ok'})
        expect(completeProfile).toHaveBeenCalledWith('nickname')
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('补填被取消时报错', async () => {
        configureApi({completeProfile: () => Promise.reject()})
        fetchMock.mockImplementation(() => json({ret: -3, msg: '', data: {}}))
        expect((await rejection(get('x'))).message).toBe('请设置联系电话')
    })

    it('-4001 ~ -4004 通知资源已不存在', async () => {
        const resourceGone = vi.fn()
        configureApi({resourceGone})
        fetchMock.mockImplementation(() => json({ret: -4003, msg: '会话不存在', data: {dialog_id: 9}}))
        await rejection(get('x'))
        expect(resourceGone).toHaveBeenCalledWith(-4003, {dialog_id: 9})
    })

    it('ret=-4099 触发加密会话重建并自动重发一次', async () => {
        const e2eExpired = vi.fn()
        configureApi({e2eExpired})
        fetchMock
            .mockImplementationOnce(() => json({ret: E2E_EXPIRED_RET, msg: '加密会话已失效，请重试', data: []}))
            .mockImplementationOnce(() => json({ret: 1, msg: 'ok', data: {recovered: true}}))
        expect(await post('x', {a: 1})).toEqual({data: {recovered: true}, msg: 'ok'})
        expect(e2eExpired).toHaveBeenCalledOnce()
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('ret=-4099 重试后仍失败时不再死循环', async () => {
        const e2eExpired = vi.fn()
        configureApi({e2eExpired})
        fetchMock.mockImplementation(() => json({ret: E2E_EXPIRED_RET, msg: '加密会话已失效，请重试', data: []}))
        const error = await rejection(post('x'))
        expect(error.ret).toBe(E2E_EXPIRED_RET)
        expect(e2eExpired).toHaveBeenCalledOnce()
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('HTTP 错误或返回格式不对', async () => {
        fetchMock.mockImplementation(() => json('oops', 500))
        expect((await rejection(post('x'))).message).toBe('请求失败，请稍后重试。')
        fetchMock.mockImplementation(() => json([1, 2]))
        expect((await rejection(post('x'))).message).toBe('返回参数错误')
    })
})

describe('网络异常', () => {
    it('GET 重试一次，仍失败则全局提示', async () => {
        vi.useFakeTimers()
        const networkError = vi.fn()
        configureApi({networkError})
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
        const promise = rejection(get('x'))
        await vi.advanceTimersByTimeAsync(1000)
        const error = await promise
        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(error).toMatchObject({ret: API_NETWORK_ERROR, handled: true})
        expect(networkError).toHaveBeenCalledOnce()
    })

    it('GET 重试成功', async () => {
        vi.useFakeTimers()
        fetchMock
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
            .mockImplementationOnce(() => json({ret: 1, msg: '', data: 2}))
        const promise = get('x')
        await vi.advanceTimersByTimeAsync(1000)
        expect((await promise).data).toBe(2)
    })

    it('GET 在 prepare 阶段改写为 POST（如加密）时仍保留网络重试', async () => {
        vi.useFakeTimers()
        configureApi({
            prepare(req) {
                req.method = 'post'
            },
        })
        fetchMock
            .mockRejectedValueOnce(new TypeError('Failed to fetch'))
            .mockImplementationOnce(() => json({ret: 1, msg: '', data: 'ok'}))
        const promise = get('x')
        await vi.advanceTimersByTimeAsync(1000)
        expect((await promise).data).toBe('ok')
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('POST 不重试；checkNetwork:false 不弹全局提示', async () => {
        const networkError = vi.fn()
        configureApi({networkError})
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
        const error = await rejection(post('x', {}, {checkNetwork: false}))
        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(error).toMatchObject({ret: API_NETWORK_ERROR, handled: false, message: '网络异常，请稍后重试。'})
        expect(networkError).not.toHaveBeenCalled()
    })

    it('主动取消', async () => {
        const controller = new AbortController()
        // 与真实 fetch 一致：信号已取消时立即拒绝，否则等取消事件
        fetchMock.mockImplementation((_, init) => new Promise((_resolve, reject) => {
            const fail = () => reject(new DOMException('Aborted', 'AbortError'))
            if (init!.signal!.aborted) {
                fail()
            }
            init!.signal!.addEventListener('abort', fail)
        }))
        const promise = rejection(post('x', {}, {signal: controller.signal}))
        controller.abort()
        expect(await promise).toMatchObject({ret: API_ABORTED, handled: true})
    })
})

describe('服务器地址', () => {
    it('客户端未设置服务器时直接报错', async () => {
        const original = window.systemInfo
        window.systemInfo = {...original, apiUrl: 'https://public/api/'}
        try {
            expect((await rejection(get('x'))).message).toBe('No server address')
            expect(fetchMock).not.toHaveBeenCalled()
        } finally {
            window.systemInfo = original
        }
    })
})
