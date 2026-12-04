import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {ApiError, request} from '@/api/client'
import {appToken} from './app-token'
import {appDialogConfirmCheck, appDialogInput, appRequest, appSelectImage, appSelectUsers, hostMethods, type HostContext} from './host-api'
import {dialogs, type InputDialog, type MessageDialog} from '@/ui/dialog'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    request: vi.fn(),
}))
vi.mock('./app-token', () => ({appToken: vi.fn()}))

const mockRequest = vi.mocked(request)
const mockToken = vi.mocked(appToken)

const token = (renew?: boolean) => appToken('okr', renew)

beforeEach(() => {
    setActivePinia(createPinia())
    dialogs.splice(0)
    mockRequest.mockReset()
    mockToken.mockReset()
    mockToken.mockImplementation((_appid, renew) => Promise.resolve({token: renew ? 'dta_new' : 'dta_old', expiredAt: 0}))
})

describe('appRequest', () => {
    it('用应用令牌请求，去掉开头的 /api/，返回接口的 data', async () => {
        mockRequest.mockResolvedValue({msg: '', data: {id: 1}})
        await expect(appRequest(token, '/api/users/info', {method: 'post', data: {a: 1}, headers: {'X-A': '1'}})).resolves.toEqual({id: 1})
        expect(mockRequest).toHaveBeenCalledWith('users/info', {
            method: 'post',
            data: {a: 1},
            headers: {'X-A': '1'},
            bearer: 'dta_old',
            checkProfile: false,
            departmentOwner: false,
        })
    })

    it('令牌失效时重换一次再试，仍失效抛 auth_failed', async () => {
        mockRequest.mockRejectedValueOnce(new ApiError(-1, 'expired', null)).mockResolvedValueOnce({msg: '', data: 'ok'})
        await expect(appRequest(token, 'users/info', {})).resolves.toBe('ok')
        expect(mockRequest.mock.calls[1]![1]!.bearer).toBe('dta_new')

        mockRequest.mockRejectedValue(new ApiError(-1, 'expired', null))
        await expect(appRequest(token, 'users/info', {})).rejects.toMatchObject({code: 'auth_failed'})
    })

    it('没有权限转成 permission_denied，其他失败转成 api_error', async () => {
        mockRequest.mockRejectedValueOnce(new ApiError(-4030, 'denied', {path: 'x'}))
        await expect(appRequest(token, 'project/lists', {})).rejects.toMatchObject({code: 'permission_denied', message: 'denied'})
        mockRequest.mockRejectedValueOnce(new ApiError(0, 'fail', {a: 1}))
        await expect(appRequest(token, 'project/lists', {})).rejects.toMatchObject({code: 'api_error', data: {ret: 0, msg: 'fail', data: {a: 1}}})
    })

    it('没有路径抛 invalid_args', async () => {
        await expect(appRequest(token, '', {})).rejects.toMatchObject({code: 'invalid_args'})
    })
})

describe('appSelectUsers', () => {
    it('参数换成选人弹窗的选项，结果拆成 users / groups', async () => {
        const open = vi.fn(() => Promise.resolve([1, 'd:5', 2] as const).then(keys => [...keys]))
        const result = await appSelectUsers({selected: [1], locked: [1], disabled: [3], max: 5, includeGroups: true, title: '选人'}, open)
        expect(result).toEqual({users: [1, 2], groups: [5]})
        expect(open).toHaveBeenCalledWith([1], expect.objectContaining({title: '选人', uncancelable: [1], disabledChoice: [3], multipleMax: 5, showDialog: true, showBot: false}))
    })

    it('beforeSubmit 收到 {users, groups}，返回 false 阻止提交；取消抛 cancelled', async () => {
        const before = vi.fn(() => false)
        const open = vi.fn(async (_value: unknown, options: {beforeSubmit?: (keys: (number | `d:${number}`)[]) => unknown}) => {
            expect(await options.beforeSubmit!([1, 'd:2'])).toBe(false)
            return null
        })
        await expect(appSelectUsers({beforeSubmit: before}, open)).rejects.toMatchObject({code: 'cancelled'})
        expect(before).toHaveBeenCalledWith({users: [1], groups: [2]})
    })
})

describe('appSelectImage', () => {
    it('尺寸和 crop 换成上传的裁剪方式，返回 {url, path}', async () => {
        const open = vi.fn(() => Promise.resolve({url: 'https://a/uploads/x.png', path: 'uploads/x.png', thumb: 'uploads/x.png_thumb.png'}))
        await expect(appSelectImage({width: 512, height: 512, crop: true}, open)).resolves.toEqual({url: 'https://a/uploads/x.png', path: 'uploads/x.png'})
        expect(open).toHaveBeenCalledWith({width: 512, height: 512, whcut: 'cover'})
        await appSelectImage(undefined, open)
        expect(open).toHaveBeenLastCalledWith({width: 0, height: 0, whcut: 'percentage'})
    })

    it('取消抛 cancelled', async () => {
        await expect(appSelectImage({}, () => Promise.resolve(null))).rejects.toMatchObject({code: 'cancelled'})
    })
})

describe('dialog 宿主方法', () => {
    const ctx: HostContext = {
        appid: 'appstore',
        win: null,
        selectUsers: vi.fn(),
        selectImage: vi.fn(),
        token,
        user: () => ({}),
        command: vi.fn(),
        download: vi.fn(),
    }

    it('dialog.confirm 透传 okType，非合法值忽略', async () => {
        const methods = hostMethods(ctx)
        const pending = methods['dialog.confirm']!({title: '删除', content: '第一行\n第二行', okType: 'danger', okText: '删除'})
        const item = dialogs.at(-1) as MessageDialog
        expect(item).toMatchObject({title: '删除', okType: 'danger', okText: '删除', content: '第一行<br>第二行'})
        await item.press('ok')
        await expect(pending).resolves.toBe(true)

        const pendingInvalid = methods['dialog.confirm']!({content: 'x', okType: 'unknown'})
        const item2 = dialogs.at(-1) as MessageDialog
        expect(item2.okType).toBe('primary')
        await item2.press('cancel')
        await expect(pendingInvalid).resolves.toBe(false)
    })

    it('dialog.confirmCheck 返回 confirmed 与 checked，取消时 checked 恒为 false，缺少 label 抛 invalid_args', async () => {
        await expect(appDialogConfirmCheck({title: '卸载'})).rejects.toMatchObject({code: 'invalid_args'})

        const p1 = appDialogConfirmCheck({
            title: '卸载应用',
            content: '确定卸载吗？',
            okType: 'danger',
            checkbox: {label: '同时删除数据', tip: '不可恢复', danger: true},
        })
        const item1 = dialogs.at(-1) as MessageDialog
        expect(item1.okType).toBe('danger')
        expect(item1.checkbox).toEqual({label: '同时删除数据', tip: '不可恢复', checked: false, danger: true})
        await item1.press('ok', true)
        await expect(p1).resolves.toEqual({confirmed: true, checked: true})

        const p2 = appDialogConfirmCheck({
            title: '卸载应用',
            checkbox: {label: '同时删除数据', checked: true},
        })
        const item2 = dialogs.at(-1) as MessageDialog
        await item2.press('cancel', true)
        await expect(p2).resolves.toEqual({confirmed: false, checked: false})
    })

    it('dialog.input 透传输入配置，确定返回输入值，取消返回 null', async () => {
        const p1 = appDialogInput({title: 'URL 安装', placeholder: 'https://...', okType: 'primary', maxlength: 120})
        const item1 = dialogs.at(-1) as InputDialog
        expect(item1).toMatchObject({title: 'URL 安装', placeholder: 'https://...', maxlength: 120, autofocus: true, multiline: false, numeric: false})
        await item1.submit('https://example.com/app.zip')
        await expect(p1).resolves.toBe('https://example.com/app.zip')

        const p2 = appDialogInput({title: '备注', multiline: true, autofocus: false})
        const item2 = dialogs.at(-1) as InputDialog
        expect(item2).toMatchObject({multiline: true, autofocus: false})
        item2.cancel()
        await expect(p2).resolves.toBeNull()
    })
})
