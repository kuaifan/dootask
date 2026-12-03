/**
 * 语音消息播放：全局只播一个，再点同一条停止；播完、窗口失活时停止
 */
import {ref, watch} from 'vue'
import {windowActive} from '@/platform/window-active'

/** 正在播放的语音地址 */
export const playingRecord = ref('')

let audio: HTMLAudioElement | null = null

export function stopRecord(): void {
    if (audio) {
        audio.pause()
        audio.removeAttribute('src')
        audio = null
    }
    playingRecord.value = ''
}

export function toggleRecord(src: string): void {
    const same = src === playingRecord.value
    stopRecord()
    if (!src || same) {
        return
    }
    const current = new Audio(src)
    current.onended = () => {
        if (audio === current) {
            stopRecord()
        }
    }
    audio = current
    playingRecord.value = src
    current.play().catch(error => {
        console.warn('[record]', error)
        if (audio === current) {
            stopRecord()
        }
    })
}

watch(windowActive, active => {
    if (!active) {
        stopRecord()
    }
})
