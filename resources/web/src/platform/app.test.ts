import {afterEach, describe, expect, it, vi} from 'vitest'

vi.mock('./env', () => ({isApp: true}))

const {appModule, appSend, isAppFirstPage, setAppCallback, waitAppBridge} = await import('./app')

afterEach(() => {
    delete window.requireModuleJs
    vi.useRealTimers()
})

function installBridge(pageName = 'firstPage') {
    const sendMessage = vi.fn()
    const modules = {
        eeui: {getPageInfo: () => ({pageName, pageType: 'web', url: '', params: {}})},
        webview: {sendMessage},
    }
    window.requireModuleJs = (name => modules[name]) as typeof window.requireModuleJs
    return sendMessage
}

describe('App 桥', () => {
    it('等待桥注入，超时返回 false', async () => {
        vi.useFakeTimers()
        const ready = waitAppBridge(1000)
        await vi.advanceTimersByTimeAsync(400)
        installBridge()
        await vi.advanceTimersByTimeAsync(200)
        await expect(ready).resolves.toBe(true)

        delete window.requireModuleJs
        const timeout = waitAppBridge(1000)
        await vi.advanceTimersByTimeAsync(1200)
        await expect(timeout).resolves.toBe(false)
    })

    it('没有桥时模块为 null，发送空操作', () => {
        expect(appModule('webview')).toBeNull()
        expect(() => appSend('setBdageNotify', {bdage: 1})).not.toThrow()
        expect(isAppFirstPage()).toBe(false)
    })

    it('发送消息带上 action，首页判断', () => {
        const sendMessage = installBridge()
        appSend('setBdageNotify', {bdage: 3, action: 'ignored'})
        expect(sendMessage).toHaveBeenCalledWith({bdage: 3, action: 'setBdageNotify'})
        expect(isAppFirstPage()).toBe(true)
        installBridge('chatPage')
        expect(isAppFirstPage()).toBe(false)
    })

    it('全局回调可撤销，且不会撤掉后来设置的', () => {
        const first = vi.fn()
        const undo = setAppCallback('__onPageResume', first)
        window.__onPageResume?.(1)
        expect(first).toHaveBeenCalledWith(1)
        undo()
        expect(window.__onPageResume).toBeUndefined()

        const undoA = setAppCallback('__onAppActive', () => {})
        const b = () => {}
        setAppCallback('__onAppActive', b)
        undoA()
        expect(window.__onAppActive).toBe(b)
        delete window.__onAppActive
    })
})
