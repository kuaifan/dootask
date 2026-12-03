/**
 * 用例共用的工具：账号、接口调用、测试数据（测试项目、测试群）
 * 测试数据按固定名称复用，不存在才创建；用例自己建的任务、文件在用例结束时删掉
 */
import path from 'node:path'
import type {APIRequestContext} from '@playwright/test'

/** 登录用例保存的登录态（不提交） */
export const AUTH_FILE = path.join(__dirname, '.auth/state.json')

export const TEST_NAME = 'E2E 自动化测试'

export function account(): {email: string, password: string} {
    const {E2E_EMAIL: email, E2E_PASSWORD: password} = process.env
    if (!email || !password) {
        throw new Error('缺少 E2E_EMAIL / E2E_PASSWORD，见 tests/e2e/playwright.config.mts')
    }
    return {email, password}
}

/** 带唯一后缀的名称，便于在界面上精确找到这次建的数据 */
export function uniqueName(prefix: string): string {
    return `${prefix} ${Date.now().toString(36)}`
}

interface ApiResult<T> {
    ret: number
    msg: string
    data: T
}

export class Api {
    private constructor(private readonly request: APIRequestContext, private readonly token: string, readonly userid: number) {}

    static async login(request: APIRequestContext): Promise<Api> {
        const data = await call<{token: string, userid: number}>(request, '', 'users/login', {type: 'login', ...account()})
        return new Api(request, data.token, data.userid)
    }

    call<T>(url: string, data: Record<string, unknown> = {}): Promise<T> {
        return call<T>(this.request, this.token, url, data)
    }

    /** 测试项目（带三个列表），没有就建 */
    async project(): Promise<number> {
        const {data} = await this.call<{data: {id: number, name: string}[]}>('project/lists', {keys: {name: TEST_NAME}, getstatistics: 'no'})
        const found = data.find(item => item.name === TEST_NAME)
        if (found) {
            return found.id
        }
        const created = await this.call<{id: number}>('project/add', {name: TEST_NAME, columns: '待处理,进行中,已完成'})
        return created.id
    }

    /** 测试群（只有自己），没有就建 */
    async group(): Promise<number> {
        const list = await this.call<{id: number, type: string, name: string}[]>('dialog/search', {key: TEST_NAME})
        const found = list.find(item => item.type === 'group' && item.name === TEST_NAME)
        if (found) {
            return found.id
        }
        const created = await this.call<{id: number}>('dialog/group/add', {chat_name: TEST_NAME, userids: [this.userid]})
        return created.id
    }
}

async function call<T>(request: APIRequestContext, token: string, url: string, data: Record<string, unknown>): Promise<T> {
    const response = await request.post(`api/${url}`, {data, headers: token ? {token} : {}})
    const body = await response.json() as ApiResult<T>
    if (body.ret !== 1) {
        throw new Error(`${url} 失败：${body.msg}`)
    }
    return body.data
}

/** 给 CDP 这类不受 Playwright 超时管的调用加硬超时，免得卡死 */
export function withTimeout<T>(promise: Promise<T>, ms = 5000): Promise<T> {
    return Promise.race([
        promise,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`超时 ${ms}ms`)), ms)),
    ])
}
