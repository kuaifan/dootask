import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'

const state = vi.hoisted(() => ({
    secondary: false,
    launchUser: null as {userid: number, token: string} | null,
    idb: new Map<string, unknown>(),
    destroyChildWindows: vi.fn(),
    clearCache: vi.fn(async () => {}),
    loadCache: vi.fn(async () => false),
    getClientId: vi.fn(async () => 'cid'),
    loadBasicData: vi.fn(),
    logoutRequest: vi.fn(() => Promise.resolve()),
    goForward: vi.fn(),
    appSend: vi.fn(),
}))

vi.mock('./launch', () => ({
    get launchUser() {
        return state.launchUser
    },
}))
vi.mock('./cache-readers', () => ({}))
vi.mock('@/platform/electron', () => ({destroyChildWindows: state.destroyChildWindows}))
vi.mock('@/platform/page', () => ({isSecondaryPage: () => state.secondary}))
vi.mock('@/platform/app', () => ({appSend: state.appSend}))
vi.mock('@/storage/idb', () => ({
    idbGet: vi.fn(async (key: string) => state.idb.get(key)),
    idbSet: vi.fn(async (key: string, value: unknown) => {
        state.idb.set(key, value)
    }),
}))
vi.mock('@/system/settings', () => ({
    useSystemStore: () => ({load: vi.fn(() => Promise.resolve())}),
}))
vi.mock('@/user/api', () => ({
    fetchUserInfo: vi.fn(() => Promise.resolve({userid: 1, token: 't'})),
    logoutRequest: state.logoutRequest,
}))
vi.mock('./cache', () => ({
    clearCache: state.clearCache,
    getClientId: state.getClientId,
    loadCache: state.loadCache,
}))
vi.mock('./basic-data', () => ({
    loadBasicData: state.loadBasicData,
    onBasicData: vi.fn(),
}))
vi.mock('./navigation', () => ({goForward: state.goForward}))
vi.mock('./router', () => ({router: {currentRoute: {value: {path: '/manage/messenger'}}}}))

const {idbSet} = await import('@/storage/idb')
const {useUserStore} = await import('@/user/store')
const {initSession, signOut} = await import('./session')
const {appStatus} = await import('./status')

beforeEach(() => {
    setActivePinia(createPinia())
    state.secondary = false
    state.launchUser = null
    state.idb.clear()
    appStatus.authExpired = ''
    vi.clearAllMocks()
    state.loadCache.mockImplementation(async () => {
        await useUserStore().restore()
        return false
    })
})

describe('signOut', () => {
    it('主窗口退登时销毁全部 Electron 子窗口并跳转登录页', async () => {
        state.secondary = false
        appStatus.authExpired = '请登录后继续...'

        await signOut(false)

        expect(state.logoutRequest).toHaveBeenCalledOnce()
        expect(state.clearCache).toHaveBeenCalledWith({userid: 0, token: ''})
        expect(appStatus.authExpired).toBe('')
        expect(state.destroyChildWindows).toHaveBeenCalledOnce()
        expect(state.goForward).toHaveBeenCalledWith({name: 'login', query: {}}, true)
    })

    it('子窗口 / 二级页退登时不触发销毁全部子窗口', async () => {
        state.secondary = true

        await signOut(false)

        expect(state.destroyChildWindows).not.toHaveBeenCalled()
    })
})

describe('initSession', () => {
    it('主页面启动带 launchUser 时写入共享 IDB 并加载到内存', async () => {
        state.secondary = false
        state.idb.set('userInfo', {userid: 5, token: 'old-3des', nickname: 'Alice'})
        state.launchUser = {userid: 5, token: 'dtv2.new'}

        await initSession()

        expect(idbSet).toHaveBeenCalledWith('userInfo', {userid: 5, token: 'dtv2.new', nickname: 'Alice'})
        expect(state.idb.get('userInfo')).toEqual({userid: 5, token: 'dtv2.new', nickname: 'Alice'})
        expect(useUserStore().token).toBe('dtv2.new')
    })

    it('二级页 / 子窗口带旧 launchUser 刷新时不反向覆写共享 IDB（清空态与新 dtv2 Token 均受保护），且自身内存可读到 launchUser', async () => {
        state.secondary = true
        state.idb.set('userInfo', {userid: 0, token: ''})
        state.launchUser = {userid: 5, token: 'old-3des'}

        await initSession()

        expect(idbSet).not.toHaveBeenCalled()
        expect(state.idb.get('userInfo')).toEqual({userid: 0, token: ''})
        expect(useUserStore().userId).toBe(5)
        expect(useUserStore().token).toBe('old-3des')
        expect(state.appSend).not.toHaveBeenCalled()

        // 共享 IDB 已更新为新 dtv2 Token 时，二级页刷新旧 URL 也不得覆盖共享 IDB
        vi.clearAllMocks()
        state.idb.set('userInfo', {userid: 5, token: 'dtv2.fresh', nickname: 'Alice'})
        await initSession()

        expect(idbSet).not.toHaveBeenCalled()
        expect(state.idb.get('userInfo')).toEqual({userid: 5, token: 'dtv2.fresh', nickname: 'Alice'})
        expect(useUserStore().userId).toBe(5)
        expect(useUserStore().token).toBe('old-3des')
        expect(useUserStore().info.nickname).toBe('Alice')
    })
})
