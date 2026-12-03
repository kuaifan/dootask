import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {get} from '@/api/client'
import {appModule, type AppUpdateResult} from '@/platform/app'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {checkAppUpdate} from './app-update'
import {openExternal} from './open'

vi.mock('@/api/client', () => ({get: vi.fn()}))
vi.mock('@/platform/app', () => ({appModule: vi.fn()}))
vi.mock('@/ui/dialog', () => ({dialog: {confirm: vi.fn()}}))
vi.mock('@/ui/toast', () => ({toast: {success: vi.fn(), error: vi.fn(), warning: vi.fn()}}))
vi.mock('./open', () => ({openExternal: vi.fn()}))

function store(result: AppUpdateResult) {
    vi.mocked(appModule).mockReturnValue({checkUpdate: (callback: (r: AppUpdateResult) => void) => callback(result)} as never)
}

beforeEach(() => {
    vi.mocked(get).mockResolvedValue({data: {version: '1.5.0'}, msg: ''})
})

afterEach(() => {
    vi.clearAllMocks()
})

describe('checkAppUpdate', () => {
    it('有新版本且不高于服务器版本时提示，确认后打开下载地址', async () => {
        store({status: 'update', version: '1.5.0', url: 'https://store/x'})
        await checkAppUpdate()
        const options = vi.mocked(dialog.confirm).mock.calls[0]![0] as {content: string, onOk: () => void}
        expect(options.content).toContain('1.5.0')
        options.onOk()
        expect(openExternal).toHaveBeenCalledWith('https://store/x')
    })

    it('新版本高于服务器版本：自动检查不提示，手动检查提示等服务器升级', async () => {
        store({status: 'update', version: '1.6.0', url: 'x'})
        await checkAppUpdate()
        expect(dialog.confirm).not.toHaveBeenCalled()
        expect(toast.warning).not.toHaveBeenCalled()
        await checkAppUpdate(true)
        expect(toast.warning).toHaveBeenCalledTimes(1)
    })

    it('已是最新、查询失败、取不到服务器版本：只有手动检查提示', async () => {
        store({status: 'latest', version: '1.5.0'})
        await checkAppUpdate()
        expect(toast.success).not.toHaveBeenCalled()
        await checkAppUpdate(true)
        expect(toast.success).toHaveBeenCalledTimes(1)

        store({status: 'error'})
        await checkAppUpdate(true)
        expect(toast.error).toHaveBeenCalledTimes(1)

        store({status: 'update', version: '1.0.0', url: 'x'})
        vi.mocked(get).mockRejectedValueOnce(new Error('x'))
        await checkAppUpdate(true)
        expect(toast.error).toHaveBeenCalledTimes(2)
        expect(dialog.confirm).not.toHaveBeenCalled()
    })
})
