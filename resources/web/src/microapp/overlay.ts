/**
 * 叠在外部应用页面上的宿主层（Electron 外部应用宿主页、浏览器桥接页）该怎么显示：
 * 有弹窗时铺满（full），只有轻提示时只占顶部（toast），否则隐藏（hidden）
 */
import {computed} from 'vue'
import {hasLayer} from '@/ui/layer/stack'
import {toastState} from '@/ui/toast'

export type OverlayMode = 'full' | 'toast' | 'hidden'

export const overlayMode = computed<OverlayMode>(() => {
    if (hasLayer()) {
        return 'full'
    }
    return toastState.toasts.length > 0 || toastState.notices.length > 0 ? 'toast' : 'hidden'
})
