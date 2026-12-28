import {beforeEach, describe, expect, it, vi} from 'vitest'
import {reactive} from 'vue'
import {createRouter, createWebHistory, type Router} from 'vue-router'
import {ApiError} from '@/api/client'

const state = vi.hoisted(() => ({
    router: null as unknown as Router,
    portrait: true,
    isApp: false,
}))
const goForward = vi.hoisted(() => vi.fn())

vi.mock('@/app/router', () => ({
    get router() {
        return state.router
    },
}))
vi.mock('@/app/navigation', () => ({goForward}))
vi.mock('@/app/window-state', () => ({
    windowState: {
        get portrait() {
            return state.portrait
        },
    },
}))
vi.mock('@/platform/env', async importOriginal => ({
    ...await importOriginal<typeof import('@/platform/env')>(),
    get isApp() {
        return state.isApp
    },
}))
vi.mock('@/shell/tabs', () => ({isTabRoute: (route: {name?: string}) => route.name === 'tab'}))

const layer = reactive({dialogId: 0, taskId: 0})
const setTask = vi.fn()

type Message = Record<string, unknown> & {type: string}

let messages: Message[] = []
let shell: typeof import('./shell')

function last(type: string): Message | undefined {
    return messages.findLast(message => message.type === type)
}

const flush = () => new Promise(resolve => setTimeout(resolve, 50))

async function boot(path = '/a', bridge = true) {
    vi.resetModules()
    messages = []
    window.history.replaceState(null, '', '/')
    state.router = createRouter({history: createWebHistory(), routes: [
        {name: 'tab', path: '/tab', component: {render: () => null}},
        {path: '/:path(.*)*', component: {render: () => null}},
    ]})
    window.SharedWebView = bridge ? {postMessage: (text: string) => messages.push(JSON.parse(text) as Message)} : undefined
    shell = await import('./shell')
    shell.installShell({
        dialogId: () => layer.dialogId,
        setDialog: vi.fn(),
        taskId: () => layer.taskId,
        setTask,
    })
    await state.router.push(path)
    await state.router.isReady()
    await flush()
}

beforeEach(() => {
    vi.clearAllMocks()
    state.portrait = true
    state.isApp = false
})

describe('层内历史', () => {
    it('启动发 boot；前进追加、替换改最后一条、后退弹出，每次都回报 state', async () => {
        await boot()
        expect(last('boot')).toMatchObject({history: ['/a'], dialogId: 0, taskId: 0})
        await state.router.push('/b')
        expect(last('state')?.['history']).toEqual(['/a', '/b'])
        await state.router.replace('/c')
        expect(last('state')?.['history']).toEqual(['/a', '/c'])
        state.router.back()
        await flush()
        expect(last('state')?.['history']).toEqual(['/a'])
    })

    it('shellGoBack：层内有历史时后退；主页面到底返回 false，上层到底发 exitLayer', async () => {
        await boot()
        await state.router.push('/b')
        expect(shell.shellGoBack()).toBe(true)
        await flush()
        expect(state.router.currentRoute.value.fullPath).toBe('/a')
        expect(shell.shellGoBack()).toBe(false)
        window.__shellSetup!({depth: 1})
        expect(shell.isShellUpperLayer()).toBe(true)
        expect(shell.shellCanGoBack()).toBe(true)
        expect(shell.shellGoBack()).toBe(true)
        expect(last('exitLayer')).toBeTruthy()
    })
})

describe('__shellNavigate', () => {
    it('恢复路由和任务，绘制后回 ready；浏览器历史对不上时用 replace 回层内上一条', async () => {
        await boot()
        messages = []
        await window.__shellNavigate!({history: ['/x', '/y'], taskId: 5}, 't1')
        expect(state.router.currentRoute.value.fullPath).toBe('/y')
        expect(setTask).toHaveBeenCalledWith(5)
        expect(last('ready')).toEqual({type: 'ready', token: 't1'})
        expect(messages.some(message => message.type === 'state')).toBe(false)

        expect(shell.shellGoBack()).toBe(true)
        await flush()
        expect(state.router.currentRoute.value.fullPath).toBe('/x')
        expect(last('state')?.['history']).toEqual(['/x'])
    })
})

describe('__shellRequest', () => {
    it('回 handler 的结果；出错时回 msg', async () => {
        await boot()
        shell.registerShellHandler('echo', params => ({got: params['v']}))
        shell.registerShellHandler('fail', () => Promise.reject({msg: '没有权限'}))
        await window.__shellRequest!('1', 'echo', {v: 2})
        expect(last('response')).toEqual({type: 'response', id: '1', ok: true, data: {got: 2}})
        await window.__shellRequest!('2', 'fail')
        expect(last('response')).toEqual({type: 'response', id: '2', ok: false, error: '没有权限'})
        await window.__shellRequest!('3', 'nope')
        expect(last('response')).toMatchObject({id: '3', ok: false, error: 'Unknown shell method: nope'})
    })

    it('出错对象带 handled: true 时（如登录失效 ApiError），响应体透传 handled: true', async () => {
        await boot()
        shell.registerShellHandler('expired', () => Promise.reject(new ApiError(-1, '请登录后继续...', {}, true)))
        shell.registerShellHandler('unhandled', () => Promise.reject(new ApiError(0, '参数错误', {}, false)))
        await window.__shellRequest!('4', 'expired')
        expect(last('response')).toEqual({type: 'response', id: '4', ok: false, error: '请登录后继续...', handled: true})
        await window.__shellRequest!('5', 'unhandled')
        expect(last('response')).toEqual({type: 'response', id: '5', ok: false, error: '参数错误'})
    })
})

describe('shellOpenNative', () => {
    it('竖屏且安装包带这个原生页时发 openNative（带首屏数据），否则 false', async () => {
        await boot()
        expect(shell.shellOpenNative('task', {taskId: 3})).toBe(false)
        window.__shellSetup!({nativePages: ['task']})
        shell.registerShellPreload<{taskId: string}>('task', ({taskId}) => ({id: Number(taskId)}))
        expect(shell.shellOpenNative('task', {taskId: 3})).toBe(true)
        expect(last('openNative')).toEqual({type: 'openNative', name: 'task', params: {taskId: '3'}, preload: {id: 3}})
        state.portrait = false
        expect(shell.shellOpenNative('task', {taskId: 3})).toBe(false)
    })
})

describe('shellYieldsTo', () => {
    it('壳还没告知原生页时先让出（免得网页按钮闪一下），告知后按有没有这个原生页；横屏不让', async () => {
        await boot()
        expect(shell.shellYieldsTo('aiAssistant')).toBe(true)
        window.__shellSetup!({nativePages: []})
        expect(shell.shellYieldsTo('aiAssistant')).toBe(false)
        window.__shellSetup!({nativePages: ['aiAssistant']})
        expect(shell.shellYieldsTo('aiAssistant')).toBe(true)
        state.portrait = false
        expect(shell.shellYieldsTo('aiAssistant')).toBe(false)
    })

    it('没接壳时：App 二级页面竖屏让出（原生按钮盖在所有页面上），浏览器里不让', async () => {
        await boot('/a', false)
        expect(shell.shellYieldsTo('aiAssistant')).toBe(false)
        state.isApp = true
        expect(shell.shellYieldsTo('aiAssistant')).toBe(true)
        state.portrait = false
        expect(shell.shellYieldsTo('aiAssistant')).toBe(false)
    })
})

describe('叠层', () => {
    it('shellOpenLayer：发 openLayer，打开后回 ready', async () => {
        await boot()
        const opened = await shell.shellOpenLayer(() => state.router.replace('/p'))
        expect(opened).toBe(true)
        expect(last('openLayer')).toMatchObject({history: ['/a']})
        expect(last('ready')).toBeTruthy()
        expect(shell.isShellUpperLayer()).toBe(true)
        expect(last('state')?.['history']).toEqual(['/p'])
    })

    it('shellOpenRoute：底栏页面回主页面看，其余叠一层', async () => {
        await boot()
        expect(shell.shellOpenRoute('/tab')).toBe(true)
        expect(goForward).toHaveBeenCalledWith('/tab')
        expect(shell.shellOpenRoute('/project/1')).toBe(false)
        await flush()
        expect(last('openLayer')).toBeTruthy()
    })
})
