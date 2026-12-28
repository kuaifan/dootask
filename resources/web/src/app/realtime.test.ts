import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {effectScope, nextTick, ref} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import {closeSocket, configureSocket} from '@/realtime/socket'
import {useUserStore} from '@/user/store'
import {startRealtime} from './realtime'
import {appStatus} from './status'

const idb = vi.hoisted(() => ({
    set: vi.fn(() => Promise.resolve()),
}))

vi.mock('@/api/client', () => ({get: vi.fn(() => Promise.resolve())}))
vi.mock('@/platform/app', () => ({appSend: vi.fn(), isAppFirstPage: () => true}))
vi.mock('@/platform/page', () => ({isSecondaryPage: () => false}))
vi.mock('@/storage/idb', () => ({idbGet: vi.fn(), idbSet: idb.set}))
vi.mock('./basic-data', () => ({loadBasicData: vi.fn()}))
vi.mock('./router', () => ({router: {currentRoute: ref({path: '/manage/messenger'})}}))

class FakeSocket {
    static CONNECTING = 0
    static OPEN = 1
    static instances: FakeSocket[] = []
    readyState = FakeSocket.CONNECTING
    onopen: (() => void) | null = null
    onmessage: ((event: {data: string}) => void) | null = null
    onclose: (() => void) | null = null
    onerror: (() => void) | null = null

    constructor(public url: string) {
        FakeSocket.instances.push(this)
    }

    send() {}

    close() {
        this.readyState = 3
    }

    open() {
        this.readyState = FakeSocket.OPEN
        this.onopen?.()
    }

    receive(message: unknown) {
        this.onmessage?.({data: JSON.stringify(message)})
    }

    drop() {
        this.readyState = 3
        this.onclose?.()
    }
}

beforeEach(() => {
    vi.useFakeTimers()
    FakeSocket.instances = []
    vi.stubGlobal('WebSocket', FakeSocket)
    setActivePinia(createPinia())
    appStatus.authExpired = ''
    vi.clearAllMocks()
})

afterEach(() => {
    closeSocket()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    configureSocket({opened: () => {}, decode: message => message, authExpired: () => {}})
    appStatus.authExpired = ''
})

describe('startRealtime 鉴权失效收口', () => {
    it('WS 收到 No member 时停止重连、清空登录态并触发全局失效提示', async () => {
        const user = useUserStore()
        user.info = {userid: 7, token: 'legacy-3des'}

        const scope = effectScope()
        scope.run(() => startRealtime())
        expect(FakeSocket.instances).toHaveLength(1)

        const ws = FakeSocket.instances[0]!
        ws.open()
        ws.receive({type: 'error', data: {error: 'No member'}})
        ws.drop()
        await nextTick()
        vi.advanceTimersByTime(30_000)

        expect(FakeSocket.instances).toHaveLength(1)
        expect(user.userId).toBe(0)
        expect(user.token).toBe('')
        expect(appStatus.authExpired).toBe('请登录后继续...')
        expect(idb.set).toHaveBeenCalledWith('userInfo', expect.objectContaining({userid: 0, token: ''}))
        scope.stop()
    })

    it('已有 HTTP 登录失效提示时不覆写文案，避免重复弹窗', async () => {
        const user = useUserStore()
        user.info = {userid: 7, token: 'legacy-3des'}
        appStatus.authExpired = '账号已在其他设备登录'

        const scope = effectScope()
        scope.run(() => startRealtime())
        const ws = FakeSocket.instances[0]!
        ws.open()
        ws.receive({type: 'error', data: {error: 'No member'}})
        ws.drop()
        await nextTick()
        vi.advanceTimersByTime(30_000)

        expect(FakeSocket.instances).toHaveLength(1)
        expect(user.userId).toBe(0)
        expect(appStatus.authExpired).toBe('账号已在其他设备登录')
        scope.stop()
    })
})
