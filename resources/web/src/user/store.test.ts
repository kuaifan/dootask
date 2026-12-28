import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'

const state = vi.hoisted(() => ({
    secondary: false,
    idb: new Map<string, unknown>(),
    appSend: vi.fn(),
}))

vi.mock('@/platform/page', () => ({isSecondaryPage: () => state.secondary}))
vi.mock('@/platform/app', () => ({appSend: state.appSend}))
vi.mock('@/storage/idb', () => ({
    idbGet: vi.fn(async (key: string) => state.idb.get(key)),
    idbSet: vi.fn(async (key: string, value: unknown) => {
        state.idb.set(key, value)
    }),
}))

const {idbSet} = await import('@/storage/idb')
const {useUserStore} = await import('./store')

beforeEach(() => {
    setActivePinia(createPinia())
    state.secondary = false
    state.idb.clear()
    vi.clearAllMocks()
})

describe('useUserStore.expire', () => {
    it('主页面失效时同步清空内存与共享 IDB 凭据并通知 App，重登后可正常恢复', async () => {
        const user = useUserStore()
        await user.save({userid: 9, token: 'old-3des', nickname: 'Bob'})
        vi.clearAllMocks()

        user.expire()

        expect(user.userId).toBe(0)
        expect(user.token).toBe('')
        expect(user.expiredToken).toBe('old-3des')
        expect(idbSet).toHaveBeenCalledWith('userInfo', expect.objectContaining({userid: 0, token: ''}))
        expect(state.idb.get('userInfo')).toMatchObject({userid: 0, token: ''})
        expect(state.appSend).toHaveBeenCalledWith('userChatList', expect.objectContaining({url: expect.stringMatching(/\?token=$/)}))
        expect(state.appSend).toHaveBeenCalledWith('userUploadUrl', expect.objectContaining({
            dirUrl: expect.stringMatching(/\?token=$/),
            chatUrl: expect.stringMatching(/\?token=$/),
        }))

        // 杀进程重启后 restore 不会读回旧 Token
        const reloaded = useUserStore()
        await reloaded.restore()
        expect(reloaded.userId).toBe(0)
        expect(reloaded.token).toBe('')

        // 重登新 dtv2 Token 后恢复正常并清理 expiredToken
        vi.clearAllMocks()
        await user.save({userid: 9, token: 'dtv2.new'})
        expect(user.userId).toBe(9)
        expect(user.token).toBe('dtv2.new')
        expect(user.expiredToken).toBe('')
        expect(state.idb.get('userInfo')).toMatchObject({userid: 9, token: 'dtv2.new'})
        expect(state.appSend).toHaveBeenCalledWith('userChatList', expect.objectContaining({url: expect.stringContaining('?token=dtv2.new')}))
    })

    it('二级页 / 子窗口失效时只清内存并记录 expiredToken，不写共享 IDB 也不覆盖 App 共享配置', () => {
        state.secondary = true
        state.idb.set('userInfo', {userid: 9, token: 'dtv2.main'})
        const user = useUserStore()
        user.info = {userid: 9, token: 'old-3des'}

        user.expire()

        expect(user.userId).toBe(0)
        expect(user.token).toBe('')
        expect(user.expiredToken).toBe('old-3des')
        expect(idbSet).not.toHaveBeenCalled()
        expect(state.idb.get('userInfo')).toEqual({userid: 9, token: 'dtv2.main'})
        expect(state.appSend).not.toHaveBeenCalled()
    })
})
