/**
 * 网页会议的 Agora 通话：加入 / 离开频道、本地麦克风与摄像头、远端用户
 * - SDK 对象（客户端、轨道）不进响应式；界面用的状态放 callState，远端用户的轨道变化后整条替换成新快照
 * - 没有麦克风 / 摄像头（DEVICE_NOT_FOUND）时不报错，只是不开；设备插拔时自动切换
 */
import {markRaw, shallowReactive} from 'vue'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import {agoraErrorCode, type AgoraClient, type AgoraRTCStatic, type LocalTrack, type MediaType, type RemoteTrack, type RemoteUser} from './agora'

export interface Participant {
    uid: number | string
    audioTrack: LocalTrack | RemoteTrack | null
    videoTrack: LocalTrack | RemoteTrack | null
}

export interface JoinParams {
    appid: string
    channel: string
    token: string
    uid: number | string
}

export const callState = shallowReactive({
    /** 已入会（显示会议画面） */
    active: false,
    local: null as Participant | null,
    remotes: [] as Participant[],
    audioLoading: false,
    videoLoading: false,
})

let sdk: AgoraRTCStatic | null = null
let client: AgoraClient | null = null
let audioTrack: LocalTrack | null = null
let videoTrack: LocalTrack | null = null

function syncLocal() {
    if (callState.local) {
        callState.local = {uid: callState.local.uid, audioTrack, videoTrack}
    }
}

function snapshot(user: RemoteUser): Participant {
    return {
        uid: user.uid,
        audioTrack: user.audioTrack ? markRaw(user.audioTrack) : null,
        videoTrack: user.videoTrack ? markRaw(user.videoTrack) : null,
    }
}

function sameUid(a: number | string, b: number | string): boolean {
    return String(a) === String(b)
}

function upsertRemote(user: RemoteUser) {
    const index = callState.remotes.findIndex(item => sameUid(item.uid, user.uid))
    const list = [...callState.remotes]
    if (index > -1) {
        list.splice(index, 1, snapshot(user))
    } else {
        list.push(snapshot(user))
    }
    callState.remotes = list
}

function hasRemote(user: RemoteUser): boolean {
    return callState.remotes.some(item => sameUid(item.uid, user.uid))
}

function onUserJoined(user: RemoteUser) {
    if (callState.local && sameUid(user.uid, callState.local.uid)) {
        return
    }
    upsertRemote(user)
}

function onUserLeft(user: RemoteUser) {
    callState.remotes = callState.remotes.filter(item => !sameUid(item.uid, user.uid))
}

async function onUserPublished(user: RemoteUser, mediaType: MediaType) {
    if (!client || !hasRemote(user)) {
        return
    }
    await client.subscribe(user, mediaType)
    upsertRemote(user)
}

async function onUserUnpublished(user: RemoteUser, mediaType: MediaType) {
    if (!client || !hasRemote(user)) {
        return
    }
    await client.unsubscribe(user, mediaType)
    upsertRemote(user)
}

/** 插上新设备时切过去；拔掉的是正在用的设备时切到第一个 */
function deviceSwitcher(current: () => LocalTrack | null, list: () => Promise<MediaDeviceInfo[]>) {
    return async ({state, device}: {state: string, device: {deviceId: string, label: string}}) => {
        const track = current()
        if (!track) {
            return
        }
        if (state === 'ACTIVE') {
            await track.setDevice(device.deviceId)
        } else if (device.label === track.getTrackLabel()) {
            const first = (await list())[0]
            if (first) {
                await track.setDevice(first.deviceId)
            }
        }
    }
}

async function createTrack(type: MediaType): Promise<LocalTrack | null> {
    try {
        const track = type === 'audio' ? await sdk!.createMicrophoneAudioTrack() : await sdk!.createCameraVideoTrack()
        return markRaw(track)
    } catch (error) {
        if (agoraErrorCode(error) === 'DEVICE_NOT_FOUND') {
            console.warn(`[meeting] ${type} device not found`, error)
            return null
        }
        throw error
    }
}

/** 加入频道并发布勾选的轨道；失败时抛出 SDK 错误（带 code） */
export async function joinCall(agora: AgoraRTCStatic, params: JoinParams, tracks: MediaType[]): Promise<void> {
    sdk = agora
    agora.onMicrophoneChanged = deviceSwitcher(() => audioTrack, () => agora.getMicrophones())
    agora.onCameraChanged = deviceSwitcher(() => videoTrack, () => agora.getCameras())
    agora.onAutoplayFailed = () => toast.warning($L('点击屏幕开始会议'))
    agora.setLogLevel(window.systemInfo.debug === 'yes' ? 0 : 3)

    client = markRaw(agora.createClient({mode: 'rtc', codec: 'vp8'}))
    client.on('user-joined', onUserJoined)
    client.on('user-left', onUserLeft)
    client.on('user-published', (user, mediaType) => void onUserPublished(user, mediaType))
    client.on('user-unpublished', (user, mediaType) => void onUserUnpublished(user, mediaType))

    const uid = await client.join(params.appid, params.channel, params.token, params.uid)
    callState.local = {uid, audioTrack: null, videoTrack: null}
    const [audio, video] = await Promise.all((['audio', 'video'] as const).map(type => tracks.includes(type) ? createTrack(type) : null))
    audioTrack = audio ?? null
    videoTrack = video ?? null
    syncLocal()
    const published = [audioTrack, videoTrack].filter((track): track is LocalTrack => !!track)
    if (published.length > 0) {
        await client.publish(published)
    }
    callState.active = true
}

/** 离开频道并释放本地轨道（出错也会清掉状态） */
export async function leaveCall(): Promise<void> {
    for (const track of [audioTrack, videoTrack]) {
        track?.stop()
        track?.close()
    }
    audioTrack = null
    videoTrack = null
    callState.local = null
    callState.remotes = []
    callState.active = false
    const current = client
    client = null
    try {
        await current?.leave()
    } catch (error) {
        console.warn('[meeting] leave', error)
    }
}

/** 开关麦克风 / 摄像头；开启失败时抛出 SDK 错误 */
export async function toggleTrack(type: MediaType): Promise<void> {
    const loadingKey = type === 'audio' ? 'audioLoading' : 'videoLoading'
    if (!client || !sdk || callState[loadingKey]) {
        return
    }
    callState[loadingKey] = true
    try {
        const current = type === 'audio' ? audioTrack : videoTrack
        if (current) {
            await client.unpublish([current])
            current.stop()
            current.close()
            setTrack(type, null)
        } else {
            const track = markRaw(type === 'audio' ? await sdk.createMicrophoneAudioTrack() : await sdk.createCameraVideoTrack())
            try {
                await client.publish([track])
            } catch (error) {
                track.close()
                throw error
            }
            setTrack(type, track)
        }
    } finally {
        callState[loadingKey] = false
    }
}

function setTrack(type: MediaType, track: LocalTrack | null) {
    if (type === 'audio') {
        audioTrack = track
    } else {
        videoTrack = track
    }
    syncLocal()
}
