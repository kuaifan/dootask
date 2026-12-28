import {afterEach, describe, expect, it, vi} from 'vitest'

const state = vi.hoisted(() => ({electron: true}))
vi.mock('./env', () => ({
    get isElectron() {
        return state.electron
    },
}))

const {destroyChildWindows, electronInvoke, electronListen, electronRequest, electronSend, focusMainWindow} = await import('./electron')

afterEach(() => {
    delete window.electron
    state.electron = true
})

function installBridge() {
    const bridge = {
        request: vi.fn((message: Record<string, unknown>, callback: (data: unknown) => void, error: (msg: string, e: unknown) => void) => {
            if (message.action === 'fail') {
                error('boom', null)
            } else {
                callback({ok: message.action})
            }
        }),
        sendMessage: vi.fn(),
        sendAsync: vi.fn(async (action: string) => `${action}:done`),
        listener: vi.fn(() => () => {}),
    }
    window.electron = bridge
    return bridge
}

describe('Electron 桥', () => {
    it('转发到 preload', async () => {
        const bridge = installBridge()
        electronSend('windowMax', {a: 1})
        expect(bridge.sendMessage).toHaveBeenCalledWith('windowMax', {a: 1})
        await expect(electronInvoke('getStore')).resolves.toBe('getStore:done')
        await expect(electronRequest({action: 'readFile'})).resolves.toEqual({ok: 'readFile'})
        await expect(electronRequest({action: 'fail'})).rejects.toThrow('boom')
        const callback = vi.fn()
        electronListen('dispatch', callback)
        expect(bridge.listener).toHaveBeenCalledWith('dispatch', expect.any(Function))
        destroyChildWindows()
        expect(bridge.sendMessage).toHaveBeenCalledWith('childWindowDestroyAll', undefined)
        focusMainWindow()
        expect(bridge.sendMessage).toHaveBeenCalledWith('mainWindowActive', undefined)
    })

    it('不在 Electron 里全部空操作', async () => {
        state.electron = false
        expect(() => electronSend('windowMax')).not.toThrow()
        expect(() => destroyChildWindows()).not.toThrow()
        expect(() => focusMainWindow()).not.toThrow()
        await expect(electronInvoke('getStore')).resolves.toBeUndefined()
        await expect(electronRequest({action: 'readFile'})).resolves.toBeUndefined()
        expect(electronListen('dispatch', () => {})).toBeTypeOf('function')
    })
})
