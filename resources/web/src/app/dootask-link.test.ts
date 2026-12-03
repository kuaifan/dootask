import {afterEach, describe, expect, it, vi} from 'vitest'
import {get} from '@/api/client'
import {shakeFile} from '@/file/shake'
import {runCommand} from '@/shell/commands'
import {deepLinkRoute, isDeepLinkId} from './deep-links'
import {openDootaskLink} from './dootask-link'
import {goForward} from './navigation'
import {openWindow} from './open'

vi.mock('@/api/client', () => ({get: vi.fn()}))
vi.mock('./navigation', () => ({goForward: vi.fn()}))
vi.mock('./open', () => ({openWindow: vi.fn()}))
vi.mock('@/shell/commands', () => ({runCommand: vi.fn()}))
vi.mock('@/file/shake', () => ({shakeFile: vi.fn()}))

afterEach(() => {
    vi.clearAllMocks()
})

describe('deep-links', () => {
    it('只认目录里的 id，返回的路由是副本', () => {
        expect(isDeepLinkId('setting_system')).toBe(true)
        expect(isDeepLinkId('toString')).toBe(false)
        const route = deepLinkRoute('setting_system')
        expect(route).toEqual({name: 'manage-setting-system', query: {tab: 'general'}})
        ;(route.query as Record<string, string>).tab = 'x'
        expect(deepLinkRoute('setting_system').query).toEqual({tab: 'general'})
    })
})

describe('openDootaskLink', () => {
    it('页面深链：目录内才跳转', () => {
        const beforeNavigate = vi.fn()
        expect(openDootaskLink('dootask://link/calendar', {beforeNavigate})).toBe(true)
        expect(goForward).toHaveBeenCalledWith({name: 'manage-calendar'})
        expect(beforeNavigate).toHaveBeenCalledWith('link')
        expect(openDootaskLink('dootask://link/unknown')).toBe(false)
        expect(goForward).toHaveBeenCalledTimes(1)
    })

    it('任务：两段时取第二段的任务 ID', () => {
        expect(openDootaskLink('dootask://task/5')).toBe(false)
        expect(runCommand).toHaveBeenLastCalledWith('task.open', 5)
        openDootaskLink('dootask://task/3/8')
        expect(runCommand).toHaveBeenLastCalledWith('task.open', 8)
    })

    it('项目：用调用方给的跳转方式', () => {
        const navigate = vi.fn()
        expect(openDootaskLink('dootask://project/7', {navigate})).toBe(true)
        expect(navigate).toHaveBeenCalledWith({name: 'manage-project', params: {projectId: 7}})
        expect(goForward).not.toHaveBeenCalled()
    })

    it('文件：数字 ID 按所在文件夹跳转并抖动，分享码打开单文件页', async () => {
        // 文件在子文件夹
        vi.mocked(get).mockResolvedValueOnce({msg: '', data: {pid: 42}})
        expect(openDootaskLink('dootask://file/9')).toBe(true)
        await vi.waitFor(() => {
            expect(goForward).toHaveBeenLastCalledWith({name: 'manage-file', params: {folderId: 42}})
            expect(shakeFile).toHaveBeenLastCalledWith(9)
        })

        // 文件在根目录
        vi.mocked(get).mockResolvedValueOnce({msg: '', data: {pid: 0}})
        expect(openDootaskLink('dootask://file/12')).toBe(true)
        await vi.waitFor(() => {
            expect(goForward).toHaveBeenLastCalledWith({name: 'manage-file'})
            expect(shakeFile).toHaveBeenLastCalledWith(12)
        })

        // 查不到时退回根目录
        vi.mocked(get).mockRejectedValueOnce(new Error('not found'))
        expect(openDootaskLink('dootask://file/15')).toBe(true)
        await vi.waitFor(() => {
            expect(goForward).toHaveBeenLastCalledWith({name: 'manage-file'})
            expect(shakeFile).toHaveBeenLastCalledWith(15)
        })

        expect(openDootaskLink('dootask://file/YWJj')).toBe(false)
        expect(vi.mocked(openWindow).mock.calls[0]![0]).toMatch(/\/single\/file\/YWJj$/)

        const openFileCode = vi.fn()
        openDootaskLink('dootask://file/YWJj', {openFileCode})
        expect(openFileCode).toHaveBeenCalledWith('YWJj')
        expect(openWindow).toHaveBeenCalledTimes(1)
    })

    it('联系人、会话、定位消息', () => {
        openDootaskLink('dootask://contact/4')
        expect(runCommand).toHaveBeenLastCalledWith('dialog.openUser', 4)
        openDootaskLink('dootask://message/10')
        expect(runCommand).toHaveBeenLastCalledWith('dialog.open', 10)
        openDootaskLink('dootask://message/10/99')
        expect(runCommand).toHaveBeenLastCalledWith('dialog.locate', {dialogId: 10, msgId: 99})
    })

    it('格式不对、未知类型不处理', () => {
        expect(openDootaskLink('https://x.com')).toBe(false)
        expect(openDootaskLink('dootask://unknown/1')).toBe(false)
        expect(runCommand).not.toHaveBeenCalled()
    })
})
