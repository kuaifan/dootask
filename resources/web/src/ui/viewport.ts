/**
 * 视口：窄屏判断（宽 ≤ 576，只看宽度）
 * 只换样式时用 Tailwind 的 narrow: / wide: 变体；结构或行为不同（按钮排法、弹出方式）时用这里
 */
import {createSharedComposable, useMediaQuery} from '@vueuse/core'

export const NARROW_QUERY = '(width <= 576px)'

export const useNarrow = createSharedComposable(() => useMediaQuery(NARROW_QUERY))

/** 触屏为主的设备（没有悬停） */
export const useTouch = createSharedComposable(() => useMediaQuery('(pointer: coarse)'))
