/**
 * 独立页（/single/*）共用
 * - routeId：路由里的正整数参数
 * - useSingleLoad：进页面加载一次（参数变了重新加载），超过 600ms 才显示加载圈；失败报错，确定后按需关闭窗口
 *   reload：手动刷新，加载期间保留原内容
 * - singleWindowOptions：打开独立窗口的选项：默认尺寸（不超过屏幕的 85%），任务、会话窗口各自由 Electron 记住上次的位置和大小（超出屏幕时放回屏幕内），隐藏系统标题栏（顶栏让位见 title-bar.ts）
 */
import {onScopeDispose, ref, watch, type Ref, type WatchSource} from 'vue'
import {ApiError} from '@/api/client'
import {dialog} from '@/ui/dialog'

const LOADING_DELAY = 600

/** 正整数参数，非法为 0 */
export function routeId(value: unknown): number {
    return typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0
}

export function useSingleLoad<T>(
    source: WatchSource<unknown>,
    fetcher: () => Promise<T>,
    options: {closeOnError: boolean},
): {data: Ref<T | null>, spinning: Ref<boolean>, reload: () => Promise<void>} {
    const data = ref<T | null>(null) as Ref<T | null>
    const spinning = ref(false)
    let timer: ReturnType<typeof setTimeout> | undefined
    let requestKey = 0

    async function load(keep: boolean) {
        const key = ++requestKey
        if (!keep) {
            data.value = null
        }
        clearTimeout(timer)
        timer = setTimeout(() => spinning.value = true, LOADING_DELAY)
        try {
            const result = await fetcher()
            if (key === requestKey) {
                data.value = result
            }
        } catch (error) {
            if (key === requestKey && error instanceof ApiError && !error.handled) {
                void dialog.error({content: error.message, onOk: options.closeOnError ? () => window.close() : undefined})
            }
        } finally {
            if (key === requestKey) {
                clearTimeout(timer)
                spinning.value = false
            }
        }
    }

    watch(source, () => load(false), {immediate: true})

    onScopeDispose(() => clearTimeout(timer))
    return {data, spinning, reload: () => load(true)}
}

export type SingleWindowKind = 'task' | 'dialog'

const WINDOW_SIZES: Record<SingleWindowKind, {width: number, height: number, minWidth: number, minHeight: number}> = {
    task: {width: 1200, height: 800, minWidth: 800, minHeight: 600},
    dialog: {width: 960, height: 720, minWidth: 400, minHeight: 500},
}

export function singleWindowOptions(kind: SingleWindowKind): {width: number, height: number, minWidth: number, minHeight: number, boundsKey: string, hideTitleBar: true} {
    const size = WINDOW_SIZES[kind]
    return {
        ...size,
        width: Math.round(Math.max(size.minWidth, Math.min(size.width, window.screen.availWidth * 0.85))),
        height: Math.round(Math.max(size.minHeight, Math.min(size.height, window.screen.availHeight * 0.85))),
        boundsKey: `single-${kind}`,
        hideTitleBar: true,
    }
}
