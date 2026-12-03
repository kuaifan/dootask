/**
 * Agora Web SDK（public/js/AgoraRTC_N-4.17.0.js，按需加载，挂在 window.AgoraRTC）里用到的部分
 */
import {originUrl} from '@/platform/url'
import {loadScript} from '@/utils/load-script'

export type MediaType = 'audio' | 'video'

export interface LocalTrack {
    isPlaying: boolean
    play(element?: HTMLElement): void
    stop(): void
    close(): void
    setDevice(deviceId: string): Promise<void>
    getTrackLabel(): string
}

export interface RemoteTrack {
    isPlaying: boolean
    play(element?: HTMLElement): void
    stop(): void
}

export interface RemoteUser {
    uid: number | string
    audioTrack?: RemoteTrack
    videoTrack?: RemoteTrack
}

export interface AgoraClient {
    join(appid: string, channel: string, token: string, uid: number | string): Promise<number | string>
    leave(): Promise<void>
    publish(tracks: LocalTrack[]): Promise<void>
    unpublish(tracks: LocalTrack[]): Promise<void>
    subscribe(user: RemoteUser, mediaType: MediaType): Promise<void>
    unsubscribe(user: RemoteUser, mediaType: MediaType): Promise<void>
    on(event: 'user-joined' | 'user-left', handler: (user: RemoteUser) => void): void
    on(event: 'user-published' | 'user-unpublished', handler: (user: RemoteUser, mediaType: MediaType) => void): void
}

interface DeviceChange {
    state: 'ACTIVE' | 'INACTIVE'
    device: {deviceId: string, label: string}
}

export interface AgoraRTCStatic {
    createClient(config: {mode: 'rtc', codec: 'vp8'}): AgoraClient
    createMicrophoneAudioTrack(): Promise<LocalTrack>
    createCameraVideoTrack(): Promise<LocalTrack>
    getMicrophones(): Promise<MediaDeviceInfo[]>
    getCameras(): Promise<MediaDeviceInfo[]>
    setLogLevel(level: number): void
    onMicrophoneChanged?: (change: DeviceChange) => void
    onCameraChanged?: (change: DeviceChange) => void
    onAutoplayFailed?: () => void
}

declare global {
    interface Window {
        AgoraRTC?: AgoraRTCStatic
    }
}

export async function loadAgora(): Promise<AgoraRTCStatic> {
    await loadScript(originUrl('js/AgoraRTC_N-4.17.0.js'))
    if (!window.AgoraRTC) {
        throw new Error('AgoraRTC not found')
    }
    return window.AgoraRTC
}

/** SDK 抛出的错误带 code（如 DEVICE_NOT_FOUND、PERMISSION_DENIED） */
export function agoraErrorCode(error: unknown): string | undefined {
    const code = (error as {code?: unknown} | null)?.code
    return typeof code === 'string' ? code : undefined
}
