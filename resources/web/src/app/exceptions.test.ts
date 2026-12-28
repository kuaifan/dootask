import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {effectScope, nextTick, reactive} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import type {AppModalDialog} from '@/platform/app'

const state = vi.hoisted(() => ({
    isSubWindow: false,
    hasEeui: false,
    route: {name: 'manage-messenger'},
    idbUser: undefined as Record<string, unknown> | undefined,
    eeui: {
        modalDialog: vi.fn(),
        modalInput: vi.fn(),
        modalDone: vi.fn(),
        toast: vi.fn(),
    },
    signOut: vi.fn(() => Promise.resolve()),
    reloadPage: vi.fn(),
    focusMainWindow: vi.fn(),
    hideKeyboard: vi.fn(),
}))

vi.mock('vue-router', () => ({useRoute: () => state.route}))
vi.mock('@/platform/env', async original => ({
    ...await original<typeof import('@/platform/env')>(),
    env: {
        get shell() {
            return state.isSubWindow ? 'electron' : (state.hasEeui ? 'app' : 'browser')
        },
        get platform() {
            return state.isSubWindow ? 'mac' : (state.hasEeui ? 'ios' : 'web')
        },
        isMainWindow: false,
        get isSubWindow() {
            return state.isSubWindow
        },
    },
}))
vi.mock('@/platform/app', () => ({
    appModule: (name: string) => name === 'eeui' && state.hasEeui ? state.eeui : null,
    hasAppNativeDialog: () => state.hasEeui,
    appSend: vi.fn(),
}))
vi.mock('@/platform/electron', () => ({focusMainWindow: state.focusMainWindow}))
vi.mock('@/platform/keyboard', () => ({hideKeyboard: state.hideKeyboard}))
vi.mock('@/platform/page', () => ({
    isSecondaryPage: () => state.isSubWindow,
    reloadPage: state.reloadPage,
}))
vi.mock('@/storage/idb', () => ({
    idbGet: vi.fn(async (key: string) => key === 'userInfo' ? state.idbUser : undefined),
    idbSet: vi.fn(async () => {}),
}))
vi.mock('@/system/settings', () => ({useSystemStore: () => ({load: vi.fn(() => Promise.resolve())})}))
vi.mock('./session', () => ({signOut: state.signOut}))

const {dialogs} = await import('@/ui/dialog')
const {useUserStore} = await import('@/user/store')
const {useAppExceptions} = await import('./exceptions')
const {appStatus} = await import('./status')

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

let scope: ReturnType<typeof effectScope> | null = null

beforeEach(() => {
    setActivePinia(createPinia())
    state.isSubWindow = false
    state.hasEeui = false
    state.route = reactive({name: 'manage-messenger'})
    state.idbUser = undefined
    appStatus.authExpired = ''
    appStatus.networkError = ''
    dialogs.splice(0)
    vi.clearAllMocks()
})

afterEach(() => {
    scope?.stop()
    scope = null
    appStatus.authExpired = ''
    dialogs.splice(0)
})

describe('useAppExceptions 登录失效弹窗', () => {
    it('App 环境下走原生 eeui.modalDialog（不落入被原生页遮挡的网页弹窗），点确定执行 signOut 且不重复弹窗', async () => {
        state.hasEeui = true
        scope = effectScope()
        scope.run(() => useAppExceptions())

        appStatus.authExpired = '请登录后继续...'
        await nextTick()

        expect(dialogs).toHaveLength(0)
        expect(state.eeui.modalDialog).toHaveBeenCalledTimes(1)
        const [options, callback] = state.eeui.modalDialog.mock.lastCall as [AppModalDialog, (index: number) => void]
        expect(options.icon).toBe('error')
        expect(options.message).toBe('请登录后继续...')
        expect(options.buttons).toEqual([{text: '确定', style: 'default'}])

        // 弹窗尚未关闭前，就算状态被改写也不会叠第二个原生弹窗
        appStatus.authExpired = '登录已过期'
        await nextTick()
        expect(state.eeui.modalDialog).toHaveBeenCalledTimes(1)

        callback(0)
        await flush()
        expect(state.signOut).toHaveBeenCalledOnce()
    })

    it('Electron 子窗口点「刷新」：共享 IDB 无新 Token 或仍为同一旧 Token 时不死循环刷新，激活主窗口并保留弹窗；主窗口重登新 Token 后才刷新', async () => {
        state.isSubWindow = true
        const user = useUserStore()
        user.info = {userid: 5, token: 'old-3des'}
        user.expire()

        scope = effectScope()
        scope.run(() => useAppExceptions())

        appStatus.authExpired = '请登录后继续...'
        await nextTick()

        expect(dialogs).toHaveLength(1)
        const item = dialogs[0]!
        expect(item.kind).toBe('message')
        if (item.kind !== 'message') {
            return
        }

        // 场景 1：共享 IDB 已被清空
        state.idbUser = {userid: 0, token: ''}
        await expect(item.press('ok')).rejects.toBe('请登录后继续...')
        expect(state.reloadPage).not.toHaveBeenCalled()
        expect(state.focusMainWindow).toHaveBeenCalledTimes(1)
        expect(item.open).toBe(true)

        // 场景 2：共享 IDB 仍是同一个已失效旧 Token
        state.idbUser = {userid: 5, token: 'old-3des'}
        await expect(item.press('ok')).rejects.toBe('请登录后继续...')
        expect(state.reloadPage).not.toHaveBeenCalled()
        expect(state.focusMainWindow).toHaveBeenCalledTimes(2)
        expect(item.open).toBe(true)

        // 场景 3：主窗口已重新登录写入新 dtv2 Token
        state.idbUser = {userid: 5, token: 'dtv2.fresh'}
        await expect(item.press('ok')).resolves.toBeUndefined()
        expect(state.reloadPage).toHaveBeenCalledOnce()
        expect(item.open).toBe(false)
    })

    it('Web 环境下保持网页弹窗并响应路由切回登录页自动关闭', async () => {
        scope = effectScope()
        scope.run(() => useAppExceptions())

        appStatus.authExpired = '请登录后继续...'
        await nextTick()

        expect(state.eeui.modalDialog).not.toHaveBeenCalled()
        expect(dialogs).toHaveLength(1)
        expect(dialogs[0]!.open).toBe(true)

        state.route.name = 'login'
        await nextTick()
        expect(dialogs[0]!.open).toBe(false)
    })
})
