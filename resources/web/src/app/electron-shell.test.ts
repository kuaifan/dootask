import {describe, expect, it, vi} from 'vitest'
import {nextTick} from 'vue'
import {electronSend, setElectronCallback, type ElectronCallbacks} from '@/platform/electron'
import {saveKeyboard} from '@/system/keyboard'
import {closeTopLayer} from '@/ui/layer/stack'
import {onWindowClose, screenshotAccelerator, setupElectronShell} from './electron-shell'

vi.mock('@/platform/env', async original => ({
    ...await original<typeof import('@/platform/env')>(),
    isElectron: true,
}))
vi.mock('@/platform/electron', async original => ({
    ...await original<typeof import('@/platform/electron')>(),
    electronSend: vi.fn(),
    electronListen: vi.fn(() => () => {}),
    setElectronCallback: vi.fn(),
}))
vi.mock('@/ui/layer/stack', () => ({closeTopLayer: vi.fn()}))
vi.mock('@/shell/download-window', () => ({openDownloadWindow: vi.fn()}))

describe('screenshotAccelerator', () => {
    it('mac 用 command，其余用 ctrl；没设置为空', () => {
        expect(screenshotAccelerator('a', true)).toBe('command+shift+a')
        expect(screenshotAccelerator('a', false)).toBe('ctrl+shift+a')
        expect(screenshotAccelerator('', true)).toBe('')
    })
})

describe('setupElectronShell', () => {
    it('关闭窗口先关最上层弹层，再问关闭拦截；注册拦截、右键菜单和截图文案、截图快捷键跟随设置', async () => {
        setupElectronShell()
        const beforeUnload = vi.mocked(setElectronCallback).mock.calls[0]![1] as ElectronCallbacks['__onBeforeUnload']
        vi.mocked(closeTopLayer).mockReturnValueOnce(true).mockReturnValueOnce(false)
        expect(beforeUnload()).toBe(true)
        expect(beforeUnload()).toBe(false)

        let unsaved = true
        const off = onWindowClose(() => unsaved)
        vi.mocked(closeTopLayer).mockReturnValue(false)
        expect(beforeUnload()).toBe(true)
        unsaved = false
        expect(beforeUnload()).toBe(false)
        off()

        const sent = vi.mocked(electronSend).mock.calls.map(([action]) => action)
        expect(sent).toEqual(expect.arrayContaining(['registerCloseInterceptor', 'setMenuLanguage', 'setScreenshotLanguage', 'bindScreenshotKey']))

        saveKeyboard({screenshot_key: 'X'})
        await nextTick()
        expect(electronSend).toHaveBeenLastCalledWith('bindScreenshotKey', {key: screenshotAccelerator('x')})
    })
})
