import {afterEach, beforeAll, describe, expect, it, vi} from 'vitest'
import {setElectronCallback, type ElectronCallbacks} from '@/platform/electron'
import {apiUrl} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import {setupLinks} from './links'
import {downloadUrl, openWindow} from './open'

vi.mock('@/platform/env', async original => ({
    ...await original<typeof import('@/platform/env')>(),
    isElectron: true,
    isApp: false,
}))
vi.mock('@/platform/electron', async original => ({
    ...await original<typeof import('@/platform/electron')>(),
    setElectronCallback: vi.fn(),
}))
vi.mock('@/shell/commands', () => ({runCommand: vi.fn()}))
vi.mock('./open', () => ({downloadUrl: vi.fn(), openExternal: vi.fn(), openWindow: vi.fn()}))

let beforeOpen: ElectronCallbacks['__onBeforeOpenWindow']
const site = (path: string) => new URL(path, apiUrl('../')).href

beforeAll(() => {
    setupLinks()
    beforeOpen = vi.mocked(setElectronCallback).mock.calls[0]![1] as typeof beforeOpen
})

afterEach(() => {
    vi.clearAllMocks()
})

describe('Electron 拦截新窗口', () => {
    it('外部站点交给系统，其余内置窗口', () => {
        expect(beforeOpen({url: 'https://zoom.us/j/1'})).toBe(false)
        expect(beforeOpen({url: 'https://github.com'})).toBe(true)
        expect(openWindow).toHaveBeenCalledWith('https://github.com')
    })

    it('按着 Ctrl 点的链接交给系统', () => {
        window.dispatchEvent(new PointerEvent('pointerdown', {ctrlKey: true}))
        expect(beforeOpen({url: 'https://github.com'})).toBe(false)
        window.dispatchEvent(new PointerEvent('pointerdown'))
        expect(beforeOpen({url: 'https://github.com'})).toBe(true)
    })

    it('下载地址走下载', () => {
        expect(beforeOpen({url: site('/uploads/a.zip')})).toBe(true)
        expect(downloadUrl).toHaveBeenCalledWith(site('/uploads/a.zip'))
    })

    it('会议、邀请链接走命令，没有实现时用内置窗口', () => {
        vi.mocked(runCommand).mockReturnValueOnce(true)
        beforeOpen({url: site('/meeting/12/abc')})
        expect(runCommand).toHaveBeenCalledWith('meeting.joinLink', '12')
        expect(openWindow).not.toHaveBeenCalled()

        vi.mocked(runCommand).mockReturnValueOnce(false)
        beforeOpen({url: site('/manage/project/invite/xyz')})
        expect(runCommand).toHaveBeenLastCalledWith('project.invite', 'xyz')
        expect(openWindow).toHaveBeenCalledWith(site('/manage/project/invite/xyz'))
    })
})
