import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest'

const state = vi.hoisted(() => ({portrait: true}))

vi.mock('@/app/window-state', () => ({
    windowState: {
        get portrait() {
            return state.portrait
        },
    },
}))
vi.mock('@/platform/env', async importOriginal => ({
    ...await importOriginal<typeof import('@/platform/env')>(),
    isApp: true,
}))

type Message = Record<string, unknown> & {type: string}

/** 应用窗口发给原生的（{type: 'main', event}）里交给主页面的事 */
let toMain: Message[] = []

const receive = (message: Message) => window.__appWindowReceive!(message as never)
const flush = () => new Promise(resolve => setTimeout(resolve))

describe('应用窗口：原生页交给主页面开', () => {
    let shell: typeof import('./shell')
    let userSelect: typeof import('./user-select')
    let mainCommand: typeof import('@/shell/main-command')

    // 应用窗口里的网页：启动脚本带 __dootaskAppWindow，通道是应用窗口的 SharedWebView（模块加载时读，只载一次）
    beforeAll(async () => {
        vi.resetModules()
        window.__dootaskAppWindow = {name: 'okr'}
        window.SharedWebView = {
            postMessage: (data: string) => {
                const message = JSON.parse(data) as {type: string, event: Message}
                if (message.type === 'main') {
                    toMain.push(message.event)
                }
            },
        } as typeof window.SharedWebView
        shell = await import('./shell')
        userSelect = await import('./user-select')
        mainCommand = await import('@/shell/main-command')
    }, 30000)

    afterAll(() => {
        delete window.__dootaskAppWindow
        delete window.__appWindowReceive
        delete window.SharedWebView
    })

    beforeEach(() => {
        state.portrait = true
        toMain = []
    })

    it('竖屏时打开原生页转给主页面', () => {
        expect(shell.shellOpenNative('meetingJoin', {meetingid: 'abc'})).toBe(true)
        expect(toMain).toEqual([{type: 'openNative', name: 'meetingJoin', params: {meetingid: 'abc'}}])
    })

    it('横屏、参数带 session（数据在本页）时不转，走网页', () => {
        expect(shell.shellOpenNative('aiGenerate', {session: 's1'})).toBe(false)
        state.portrait = false
        expect(shell.shellOpenNative('aiAssistant')).toBe(false)
        expect(toMain).toEqual([])
    })

    it('选择会员：主页面开原生页，确定经本页 beforeSubmit，关闭转回本页', async () => {
        const submit = vi.fn(async (keys: unknown[]) => keys.length > 1)
        const close = vi.fn()
        const before = () => true
        expect(userSelect.openNativeUserSelect({title: '选人', beforeSubmit: before}, [3], {submit, close})).toBe(true)
        const open = toMain[0] as Message & {id: string}
        expect(open).toEqual({type: 'userSelect', id: 'okr-1', options: {title: '选人'}, value: [3]})

        receive({type: 'userSelectSubmit', id: open.id, call: 7, keys: [3]})
        await flush()
        receive({type: 'userSelectSubmit', id: open.id, call: 8, keys: [3, 'd:5']})
        await flush()
        expect(submit).toHaveBeenLastCalledWith([3, 'd:5'])
        expect(toMain.slice(1)).toEqual([
            {type: 'userSelectSubmitted', call: 7, ok: false},
            {type: 'userSelectSubmitted', call: 8, ok: true},
        ])

        receive({type: 'userSelectClose', id: open.id})
        expect(close).toHaveBeenCalledOnce()
        // 关了以后再来的确定按不通过回
        receive({type: 'userSelectSubmit', id: open.id, call: 9, keys: []})
        await flush()
        expect(toMain.at(-1)).toEqual({type: 'userSelectSubmitted', call: 9, ok: false})
    })

    it('全局命令转给主页面', () => {
        mainCommand.runAppCommand('task.open', 12)
        expect(toMain).toEqual([{type: 'command', name: 'task.open', arg: 12}])
    })
})

describe('主页面：替应用窗口开选择会员页', {timeout: 30000}, () => {
    async function bootMain(opened: boolean) {
        vi.resetModules()
        const sent: {name: string, message: Message}[] = []
        vi.doMock('./shell', () => ({
            shellOpenNative: vi.fn(() => opened),
            shellSendAppWindow: (name: string, message: Message) => sent.push({name, message}),
        }))
        const {handleAppWindowEvent} = await import('./app-window')
        return {sent, handleAppWindowEvent}
    }

    afterEach(() => {
        vi.doUnmock('./shell')
    })

    it('确定转给应用窗口，等它回结果；关闭也转回去', async () => {
        const {sent, handleAppWindowEvent} = await bootMain(true)
        handleAppWindowEvent({type: 'userSelect', window: 'okr', id: 'okr-1', options: {}, value: []})
        const {userSelectHandlers} = await import('./user-select')
        const handlers = userSelectHandlers()

        const result = handlers['userSelect.submit']({session: 'select-1', keys: ['u:3', 'd:5']})
        expect(sent).toEqual([{name: 'okr', message: {type: 'userSelectSubmit', id: 'okr-1', call: 1, keys: [3, 'd:5']}}])
        handleAppWindowEvent({type: 'userSelectSubmitted', window: 'okr', call: 1, ok: true})
        await expect(result).resolves.toBe(true)

        handlers['userSelect.close']({session: 'select-1'})
        expect(sent.at(-1)).toEqual({name: 'okr', message: {type: 'userSelectClose', id: 'okr-1'}})
    })

    it('原生页没开成：告诉应用窗口已关闭', async () => {
        const {sent, handleAppWindowEvent} = await bootMain(false)
        handleAppWindowEvent({type: 'userSelect', window: 'okr', id: 'okr-2', options: {}, value: []})
        expect(sent).toEqual([{name: 'okr', message: {type: 'userSelectClose', id: 'okr-2'}}])
    })

    it('打开原生页在主页面执行，带上应用入口', async () => {
        const {handleAppWindowEvent} = await bootMain(true)
        const {shellOpenNative} = await import('./shell')
        handleAppWindowEvent({type: 'openNative', window: 'okr', name: 'aiAssistant', params: {}})
        expect(shellOpenNative).toHaveBeenCalledWith('aiAssistant', {appWindow: 'okr'})
    })
})
