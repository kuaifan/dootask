/**
 * 语音录制（public/js/recorder 下的 Recorder 脚本，首次用到时加载，界面语言跟随中文 / 英文）
 * - mp3、64kbps、32kHz，开启降噪和回声消除，最长 3 分钟自动停止
 * - 开始前停止正在播放的语音；不足 600ms 提示「说话时间太短」
 * - 录音中时长 1 秒没增长视为失败（如权限被拒、设备被占用），自动取消并提示
 * - App 里录音期间安卓报麦克风权限被拒时直接取消
 */
import {onScopeDispose, ref, shallowRef} from 'vue'
import {$L, languageName} from '@/i18n'
import {setAppCallback} from '@/platform/app'
import {originUrl} from '@/platform/url'
import {toast} from '@/ui/toast'
import {loadScript} from '@/utils/load-script'
import {stopRecord as stopPlaying} from '../record-player'

interface RecorderInstance {
    open(success: () => void, fail: (msg: string) => void): void
    start(): void
    stop(success: (blob: Blob, duration: number) => void, fail: (msg: string) => void): void
    close(): void
}

interface WaveView {
    input(buffer: Int16Array, powerLevel: number, sampleRate: number): void
}

interface RecorderStatic {
    (options: Record<string, unknown>): RecorderInstance
    Support(): boolean
    FrequencyHistogramView(options: Record<string, unknown>): WaveView
    i18n: {lang: string}
    CLog: (...args: unknown[]) => void
}

declare global {
    interface Window {
        Recorder?: RecorderStatic
    }
}

export type RecordState = 'stop' | 'ready' | 'ing'

export interface RecordResult {
    blob: Blob
    duration: number
}

const MAX_DURATION = 3 * 60 * 1000
const MIN_DURATION = 600

let loading: Promise<RecorderStatic | null> | null = null

function loadRecorder(): Promise<RecorderStatic | null> {
    const lang = languageName.startsWith('zh') ? 'zh-CN' : 'en-US'
    loading ??= (async () => {
        for (const file of ['recorder.mp3.min.js', 'lib.fft.js', 'frequency.histogram.view.js', `i18n/${lang}.js`]) {
            await loadScript(originUrl(`js/recorder/${file}`))
        }
        const Recorder = window.Recorder
        if (typeof Recorder !== 'function') {
            return null
        }
        Recorder.i18n.lang = lang
        if (!import.meta.env.DEV) {
            Recorder.CLog = () => {}
        }
        return Recorder.Support() ? Recorder : null
    })().catch(() => {
        loading = null
        return null
    })
    return loading
}

/**
 * onResult：录完（未取消、时长够）时调用；convert 为真表示要转文字
 */
export function useRecorder(onResult: (result: RecordResult, convert: boolean) => void) {
    const supported = ref(false)
    const state = ref<RecordState>('stop')
    const duration = ref(0)
    const waveElement = shallowRef<HTMLElement | null>(null)
    let recorder: RecorderInstance | null = null
    let wave: WaveView | null = null
    let lastDuration = -1
    let releasePermission: (() => void) | null = null

    void loadRecorder().then(Recorder => {
        if (!Recorder) {
            return
        }
        recorder = Recorder({
            type: 'mp3',
            bitRate: 64,
            sampleRate: 32000,
            audioTrackSet: {noiseSuppression: true, echoCancellation: true},
            disableEnvInFix: false,
            onProcess: (buffers: Int16Array[], powerLevel: number, ms: number, sampleRate: number) => {
                wave?.input(buffers[buffers.length - 1]!, powerLevel, sampleRate)
                duration.value = ms
                if (ms >= MAX_DURATION) {
                    stop(false)
                }
            },
        })
        supported.value = true
    })

    const watchdog = setInterval(() => {
        if (state.value !== 'ing') {
            lastDuration = -1
            return
        }
        if (lastDuration === duration.value) {
            stop(true)
            toast.warning($L('录音失败，请重试'))
        }
        lastDuration = duration.value
    }, 1000)
    onScopeDispose(() => {
        clearInterval(watchdog)
        stop(true)
    })

    function start(): boolean {
        if (!recorder || state.value !== 'stop') {
            return false
        }
        stopPlaying()
        duration.value = 0
        state.value = 'ready'
        releasePermission = setAppCallback('__onPermissionRequest', (type, granted) => {
            if (type === 'recordAudio' && !granted) {
                stop(true)
            }
        })
        const current = recorder
        current.open(() => {
            if (state.value !== 'ready') {
                current.close()
                return
            }
            state.value = 'ing'
            if (waveElement.value && window.Recorder) {
                waveElement.value.innerHTML = ''
                wave = window.Recorder.FrequencyHistogramView({elem: waveElement.value, lineCount: 90, position: 0, minHeight: 1, stripeEnable: false})
            }
            // 稍等再开始，避开按下时的杂音
            setTimeout(() => {
                if (state.value === 'stop') {
                    current.close()
                } else {
                    current.start()
                }
            }, 300)
        }, msg => {
            state.value = 'stop'
            toast.error(msg || $L('打开录音失败'))
        })
        return true
    }

    /** 停止：没在录时返回 false */
    function stop(cancel: boolean, convert = false): boolean {
        const previous = state.value
        state.value = 'stop'
        wave = null
        releasePermission?.()
        releasePermission = null
        if (previous !== 'ing' || !recorder) {
            return previous === 'ready'
        }
        const current = recorder
        current.stop((blob, ms) => {
            current.close()
            if (cancel) {
                return
            }
            if (ms < MIN_DURATION) {
                toast.warning($L('说话时间太短'))
                return
            }
            duration.value = ms
            onResult({blob, duration: ms}, convert)
        }, msg => {
            current.close()
            if (!cancel) {
                toast.error(msg || $L('录音失败'))
            }
        })
        return true
    }

    return {supported, state, duration, waveElement, start, stop}
}

/** 00:00″00 */
export function formatRecordDuration(ms: number): string {
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${pad(Math.floor(ms / 60000))}:${pad(Math.floor(ms / 1000) % 60)}″${pad(Math.floor(ms % 1000 / 10))}`
}
