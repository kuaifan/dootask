import {createPinia, setActivePinia} from 'pinia'
import {beforeEach, describe, expect, it, vi} from 'vitest'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
    post: vi.fn(),
}))
vi.mock('@/platform/app', () => ({appModule: () => null, appSend: vi.fn(), setAppCallback: vi.fn(() => () => {})}))
vi.mock('@/app/open', () => ({openWindow: vi.fn()}))

const {get, post} = await import('@/api/client')
const {appSend} = await import('@/platform/app')
const {useUserStore} = await import('@/user/store')
const {meetingUserid} = await import('./uid')
const {agoraErrorMessage} = await import('./agora-errors')
const {meetingSharekey} = await import('./sharekey')
const {callState, joinCall, leaveCall, toggleTrack} = await import('./call')
const {handleAppMeetingEvent, meetingState, meetingWindowUrl, openCreate, openGuest, openJoin, startMeeting} = await import('./manager')

describe('meetingWindowUrl', () => {
    it('按当前服务器地址重拼会议链接，避免 APP_URL 域名不同导致 Electron 丢失 preload', () => {
        const prev = window.systemInfo
        window.systemInfo = {...prev, apiUrl: 'http://localhost:2222/api/'}
        try {
            const href = meetingWindowUrl(
                'https://external.example.com/meeting/498295/abc==',
                {nickname: 'DooTask', userimg: 'https://external.example.com/a.jpg'},
                ['audio'],
            )
            const url = new URL(href)
            expect(url.origin).toBe('http://localhost:2222')
            expect(url.pathname).toBe('/meeting/498295/abc==')
            expect(url.searchParams.get('type')).toBe('direct')
            expect(url.searchParams.get('nickname')).toBe('DooTask')
            expect(url.searchParams.get('audio')).toBe('1')
            expect(url.searchParams.get('video')).toBe('0')
        } finally {
            window.systemInfo = prev
        }
    })
})

describe('meetingUserid', () => {
    it('成员 uid 除以 1000 取整，访客（≥ 40 亿）为 0', () => {
        expect(meetingUserid(7_123)).toBe(7)
        expect(meetingUserid('12999')).toBe(12)
        expect(meetingUserid(4_000_000_001)).toBe(0)
        expect(meetingUserid(undefined)).toBe(0)
    })
})

describe('agoraErrorMessage', () => {
    it('按语言取，没有的语言用英文，不认识的为 null', () => {
        expect(agoraErrorMessage('INVALID_PARAMS', 'zh')).toBe('非法参数。')
        expect(agoraErrorMessage('INVALID_PARAMS', 'xx')).toBe('Invalid parameters.')
        expect(agoraErrorMessage('NOPE', 'zh')).toBeNull()
        expect(agoraErrorMessage(undefined, 'zh')).toBeNull()
    })
})

describe('会议表单', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        useUserStore().info = {...useUserStore().info, userid: 5, token: 't'}
        vi.mocked(get).mockReset()
        vi.mocked(post).mockReset()
        meetingState.formOpen = false
    })

    it('新会议带上自己、默认开麦；从会话发起时填入会话成员（不含机器人）', async () => {
        vi.mocked(get).mockResolvedValue({msg: '', data: [{userid: 3}, {userid: 9, bot: 1}, {userid: 5}]})
        openCreate({userids: [3], dialogId: 8})
        expect(meetingState.form).toMatchObject({type: 'create', userids: [3, 5], tracks: ['audio']})
        expect(meetingState.formOpen).toBe(true)
        await vi.waitFor(() => expect(meetingState.loading).toBe(0))
        expect(get).toHaveBeenCalledWith('dialog/user', {dialog_id: 8})
        expect(meetingState.form.userids).toEqual([3, 5])
    })

    it('加入会议带频道 ID 时只读', () => {
        openJoin({meetingid: '123', name: '周会'})
        expect(meetingState.form).toMatchObject({type: 'join', meetingid: '123', name: '周会', meetingdisabled: true})
        openJoin()
        expect(meetingState.form.meetingdisabled).toBe(false)
    })

    it('分享链接访客：表单不可改频道 ID，sharekey 进请求头', () => {
        openGuest({meetingid: '42', sharekey: 'abc', nickname: '访客', avatar: '', audio: false, video: true, direct: false})
        expect(meetingState.form).toMatchObject({meetingid: '42', meetingdisabled: true, username: '访客', tracks: ['audio', 'video']})
        expect(meetingSharekey()).toBe('abc')
        openJoin()
        expect(meetingSharekey()).toBe('')
    })

    it('startMeeting 不弹表单，失败时返回错误信息', async () => {
        const {ApiError} = await import('@/api/client')
        vi.mocked(post).mockRejectedValue(new ApiError(0, '会议功能未开启', {}))
        await expect(startMeeting({type: 'create', userids: [3]})).resolves.toBe('会议功能未开启')
        expect(meetingState.formOpen).toBe(false)
        expect(vi.mocked(post).mock.calls[0]![1]).toMatchObject({type: 'create', userids: [3, 5]})
    })

    it('网页内通话中不换表单（保住标题、频道 ID），展开会议窗口', async () => {
        openJoin({meetingid: '77', name: '周会'})
        callState.active = true
        meetingState.formOpen = false
        meetingState.mini = true
        try {
            openCreate()
            openJoin()
            expect(meetingState.form).toMatchObject({meetingid: '77', name: '周会'})
            expect(meetingState.formOpen).toBe(false)
            expect(meetingState.mini).toBe(false)
            await expect(startMeeting({type: 'create'})).resolves.toBe('正在会议中，无法进入其他会议室')
            expect(post).not.toHaveBeenCalled()
        } finally {
            callState.active = false
        }
    })
})

describe('App 原生会议事件', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        useUserStore().info = {...useUserStore().info, userid: 5, token: 't'}
        vi.mocked(appSend).mockClear()
    })

    it('status 写入会中状态，success 关闭表单', () => {
        handleAppMeetingEvent({act: 'status', status: true})
        expect(meetingState.appMeetingShow).toBe(true)
        meetingState.formOpen = true
        handleAppMeetingEvent({act: 'success'})
        expect(meetingState.formOpen).toBe(false)
    })

    it('getInfo 按 uid 取成员或访客资料回给原生', async () => {
        vi.mocked(get).mockResolvedValueOnce({msg: '', data: [{nickname: '张三', userimg: 'a.png'}]})
        handleAppMeetingEvent({act: 'getInfo', uuid: 3001})
        await vi.waitFor(() => expect(appSend).toHaveBeenCalled())
        expect(get).toHaveBeenLastCalledWith('users/basic', {userid: 3})
        expect(appSend).toHaveBeenLastCalledWith('updateMeetingInfo', {infos: {uuid: 3001, avatar: 'a.png', username: '张三'}})

        vi.mocked(get).mockResolvedValueOnce({msg: '', data: {nickname: '访客', userimg: 'b.png'}})
        handleAppMeetingEvent({act: 'getInfo', uuid: 4_000_000_009})
        await vi.waitFor(() => expect(appSend).toHaveBeenCalledTimes(2))
        expect(get).toHaveBeenLastCalledWith('users/meeting/tourist', {tourist_id: 4_000_000_009})
    })
})

function fakeTrack() {
    return {isPlaying: false, play: vi.fn(), stop: vi.fn(), close: vi.fn(), setDevice: vi.fn(), getTrackLabel: () => 'mic'}
}

function fakeAgora(options: {noCamera?: boolean} = {}) {
    const handlers: Record<string, (...args: unknown[]) => unknown> = {}
    const client = {
        join: vi.fn(async () => 7001),
        leave: vi.fn(async () => {}),
        publish: vi.fn(async () => {}),
        unpublish: vi.fn(async () => {}),
        subscribe: vi.fn(async (user: Record<string, unknown>, type: string) => {
            user[`${type}Track`] = fakeTrack()
        }),
        unsubscribe: vi.fn(async (user: Record<string, unknown>, type: string) => {
            delete user[`${type}Track`]
        }),
        on: vi.fn((event: string, handler: (...args: unknown[]) => unknown) => {
            handlers[event] = handler
        }),
    }
    const agora = {
        createClient: () => client,
        createMicrophoneAudioTrack: vi.fn(async () => fakeTrack()),
        createCameraVideoTrack: vi.fn(async () => {
            if (options.noCamera) {
                throw Object.assign(new Error('no camera'), {code: 'DEVICE_NOT_FOUND'})
            }
            return fakeTrack()
        }),
        getMicrophones: vi.fn(async () => []),
        getCameras: vi.fn(async () => []),
        setLogLevel: vi.fn(),
    }
    return {agora, client, handlers}
}

describe('Agora 通话', () => {
    beforeEach(async () => {
        window.systemInfo = {...window.systemInfo, debug: 'no'}
        await leaveCall()
    })

    it('没有摄像头时只发布麦克风；远端用户发布后自动订阅', async () => {
        const {agora, client, handlers} = fakeAgora({noCamera: true})
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        await joinCall(agora as never, {appid: 'a', channel: 'c', token: 't', uid: 7001}, ['audio', 'video'])
        expect(callState.active).toBe(true)
        expect(callState.local?.audioTrack).toBeTruthy()
        expect(callState.local?.videoTrack).toBeNull()
        expect(client.publish).toHaveBeenCalledWith([expect.anything()])

        const remote = {uid: 9001}
        handlers['user-joined']!({uid: 7001})
        handlers['user-joined']!(remote)
        expect(callState.remotes.map(item => item.uid)).toEqual([9001])
        await handlers['user-published']!(remote, 'video')
        expect(callState.remotes[0]!.videoTrack).toBeTruthy()
        await handlers['user-unpublished']!(remote, 'video')
        expect(callState.remotes[0]!.videoTrack).toBeNull()
        handlers['user-left']!(remote)
        expect(callState.remotes).toEqual([])
    })

    it('开关麦克风；离开后释放轨道、清空状态', async () => {
        const {agora, client} = fakeAgora()
        await joinCall(agora as never, {appid: 'a', channel: 'c', token: 't', uid: 7001}, ['audio'])
        const mic = callState.local!.audioTrack!
        await toggleTrack('audio')
        expect(client.unpublish).toHaveBeenCalledWith([mic])
        expect(callState.local?.audioTrack).toBeNull()
        await toggleTrack('audio')
        expect(callState.local?.audioTrack).toBeTruthy()
        await leaveCall()
        expect(client.leave).toHaveBeenCalled()
        expect(callState).toMatchObject({active: false, local: null, remotes: []})
    })
})
