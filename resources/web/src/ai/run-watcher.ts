/**
 * Run 订阅器：订阅事件流，用 PartsBuilder 归约，合并后回调 parts（浮窗与会话里的 AI 消息共用）
 */
import {ERROR_CANCELLED, isInterrupt, PartsBuilder, subscribeRun, type AgEvent, type AiPart, type RunResult} from './protocol'

export type RunPhase = 'running' | 'waiting_confirm' | 'cancelled'

/** 事件 → 运行阶段：running（首段或确认后恢复）/ waiting_confirm / cancelled；其余为 null */
export function phaseOf(event: AgEvent | undefined): RunPhase | null {
    switch (event?.type) {
        case 'RUN_STARTED':
            return 'running'
        case 'RUN_FINISHED':
            return isInterrupt(event) ? 'waiting_confirm' : null
        case 'RUN_ERROR':
            return event.code === ERROR_CANCELLED ? 'cancelled' : null
    }
    return null
}

export interface WatchOptions {
    /** 完整事件地址（含 token），从头回放 */
    url: string
    /**
     * 按时间合并（毫秒）；不传时逐帧合并
     * 页面不绘制时（如 App 里被原生页盖住的 WebView）没有下一帧，要传它，否则内容要等事件流结束才一次出来
     */
    interval?: number
    onParts: (parts: AiPart[]) => void
    onPhase?: (phase: RunPhase, event: AgEvent) => void
    onDone?: (result: RunResult) => void
}

export function watchRun({url, interval, onParts, onPhase, onDone}: WatchOptions): {close: () => void} {
    const builder = new PartsBuilder()
    const byFrame = !interval
    let pending: number | null = null
    let flushedAt = 0

    const cancel = () => {
        if (pending !== null) {
            if (byFrame) {
                cancelAnimationFrame(pending)
            } else {
                clearTimeout(pending)
            }
            pending = null
        }
    }
    const flush = () => {
        cancel()
        flushedAt = Date.now()
        onParts(builder.parts.map(part => ({...part})))
    }
    const schedule = () => {
        if (pending !== null) {
            return
        }
        if (byFrame) {
            pending = requestAnimationFrame(flush)
            return
        }
        // 距上次已超过间隔就立即推，否则到点补推（事件本身驱动推送，计时器被限流时也不会卡住）
        const wait = interval - (Date.now() - flushedAt)
        if (wait <= 0) {
            flush()
        } else {
            pending = window.setTimeout(flush, wait)
        }
    }

    const sub = subscribeRun({
        url,
        onEvent: event => {
            builder.apply(event)
            const phase = phaseOf(event)
            if (phase) {
                onPhase?.(phase, event)
            }
            schedule()
        },
        onDone: result => {
            flush()
            onDone?.(result)
        },
    })

    return {
        close() {
            cancel()
            sub.close()
        },
    }
}
