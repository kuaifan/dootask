/**
 * 浮层开着时点进 iframe（应用页、文件预览、Office 等）也算点外面：iframe 里的按下、焦点事件到不了主页面，
 * Reka 的点外面关闭收不到；这时主窗口失去焦点、activeElement 变成那个 iframe，据此关掉（在组件 setup 里调用）
 */
import type {Ref} from 'vue'
import {useEventListener} from '@vueuse/core'

export function useDismissOnIframeFocus(open: Ref<boolean>, close: () => void): void {
    useEventListener(window, 'blur', () => {
        if (!open.value) {
            return
        }
        // blur 时 activeElement 可能还没换成 iframe，等一下再看
        setTimeout(() => {
            if (open.value && document.activeElement instanceof HTMLIFrameElement) {
                close()
            }
        })
    })
}
