import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest'
import {nextTick} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import {post} from '@/api/client'
import {appSend} from '@/platform/app'
import {runCommand} from '@/shell/commands'
import {idbCheck} from '@/storage/idb'
import {useUserStore} from '@/user/store'
import {deviceName, setupAppShell} from './app-shell'
import {checkAppUpdate} from './app-update'
import {goForward} from './navigation'

vi.mock('@/platform/env', async original => ({
    ...await original<typeof import('@/platform/env')>(),
    isApp: true,
}))
const webview = {hideSnapshot: vi.fn(), showSnapshot: vi.fn(), createSnapshot: vi.fn(), setHapticBackEnabled: vi.fn()}
const eeui = {setCachesString: vi.fn(), getDeviceInfo: vi.fn()}
vi.mock('@/platform/app', async original => ({
    ...await original<typeof import('@/platform/app')>(),
    appModule: vi.fn((name: string) => name === 'webview' ? webview : eeui),
    appSend: vi.fn(),
    isAppFirstPage: () => true,
}))
vi.mock('@/platform/safe-area', () => ({refreshSafeArea: vi.fn()}))
vi.mock('@/api/client', () => ({post: vi.fn(() => Promise.resolve())}))
vi.mock('@/storage/idb', () => ({idbCheck: vi.fn(() => Promise.resolve(true))}))
vi.mock('@/shell/commands', () => ({runCommand: vi.fn()}))
vi.mock('./app-update', () => ({checkAppUpdate: vi.fn()}))
vi.mock('./navigation', () => ({goForward: vi.fn()}))
vi.mock('./router', () => ({router: {currentRoute: {value: {name: 'manage-dashboard'}}}}))

beforeAll(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    setupAppShell()
})

beforeEach(() => {
    vi.clearAllMocks()
})

afterEach(() => {
    vi.clearAllTimers()
})

describe('deviceName', () => {
    it('安卓用型号（不含品牌时加品牌），iOS 用设备名', () => {
        const android = {systemName: 'Android', brand: 'Xiaomi', model: '2201', deviceName: ''}
        expect(deviceName({...android, modelName: 'Xiaomi 12'})).toBe('Xiaomi 12')
        expect(deviceName({...android, modelName: '12'})).toBe('Xiaomi 2201')
        expect(deviceName({systemName: 'iOS', brand: 'Apple', model: 'iPhone', modelName: 'iPhone 15', deviceName: ''})).toBe('iPhone 15')
    })
})

describe('setupAppShell', () => {
    it('登录后告诉壳、上报设备、6 秒后注册推送；退出后移除推送', async () => {
        eeui.getDeviceInfo.mockImplementation(callback => callback({status: 'success', brand: 'Apple', model: 'iPhone', modelName: 'iPhone 15', deviceName: '', systemName: 'iOS', systemVersion: '18'}))
        const user = useUserStore()
        user.info = {...user.info, userid: 5, token: 't'}
        await nextTick()
        expect(appSend).toHaveBeenCalledWith('initApp', expect.objectContaining({userid: 5, token: 't'}))
        expect(post).toHaveBeenCalledWith('users/device/edit', {device_name: 'iPhone 15', app_brand: 'Apple', app_model: 'iPhone', app_os: 'iOS 18'}, {checkNetwork: false})
        vi.advanceTimersByTime(6000)
        expect(appSend).toHaveBeenCalledWith('setUmengAlias')

        user.info = {...user.info, userid: 0, token: ''}
        await nextTick()
        expect(appSend).toHaveBeenLastCalledWith('delUmengAlias')
    })

    it('切到后台 500ms 后截快照盖住；期间回到前台不盖', () => {
        webview.createSnapshot.mockImplementation(callback => callback(true))
        window.__onAppDeactive!()
        vi.advanceTimersByTime(500)
        expect(webview.showSnapshot).toHaveBeenCalledTimes(1)

        window.__onAppDeactive!()
        window.__onAppActive!()
        vi.advanceTimersByTime(500)
        expect(webview.showSnapshot).toHaveBeenCalledTimes(1)
    })

    it('回到前台去掉快照，每天只检查一次更新；IndexedDB 失效时不继续', async () => {
        window.__onAppActive!()
        await vi.waitFor(() => expect(webview.hideSnapshot).toHaveBeenCalled())
        const checks = vi.mocked(checkAppUpdate).mock.calls.length
        window.__onAppActive!()
        await Promise.resolve()
        await Promise.resolve()
        expect(checkAppUpdate).toHaveBeenCalledTimes(checks)

        vi.clearAllMocks()
        vi.mocked(idbCheck).mockResolvedValueOnce(false)
        const reload = vi.fn()
        vi.stubGlobal('location', {...window.location, reload})
        window.__onAppActive!()
        await vi.waitFor(() => expect(reload).toHaveBeenCalled())
        expect(webview.hideSnapshot).not.toHaveBeenCalled()
        vi.unstubAllGlobals()

        // 无打开浮层但 body 残留 pointer-events: none 时，回前台后自动清理
        document.body.style.pointerEvents = 'none'
        window.__onAppActive!()
        await vi.waitFor(() => expect(webview.hideSnapshot).toHaveBeenCalled())
        vi.advanceTimersByTime(400)
        expect(document.body.style.pointerEvents).toBe('')
    })

    it('深链接补上开头的 /；点推送通知回到消息页并打开会话', () => {
        window.__handleLink!('manage/calendar')
        expect(goForward).toHaveBeenCalledWith('/manage/calendar')

        useUserStore().info = {...useUserStore().info, userid: 5, token: 't'}
        window.__onNotificationClick!({dialog_id: 10, msg_id: 99})
        expect(goForward).toHaveBeenLastCalledWith({name: 'manage-messenger'})
        expect(runCommand).toHaveBeenCalledWith('dialog.locate', {dialogId: 10, msgId: 99})
        window.__onNotificationClick!({dialog_id: 10})
        expect(runCommand).toHaveBeenLastCalledWith('dialog.open', 10)
    })
})
