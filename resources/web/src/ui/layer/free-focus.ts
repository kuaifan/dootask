import {toValue, type MaybeRefOrGetter} from 'vue'
import {useEventListener} from '@vueuse/core'

/**
 * 弹窗打开时仍要能输入的浮层（AI 浮窗、微应用窗口）
 *
 * 弹窗会把焦点锁在自己里面：焦点一离开就拉回去。这里让焦点进这块元素的那次切换不被弹窗看到。
 * 指针另有一层限制（弹窗打开时 body 不接收指针事件），浮层自己加 pointer-events-auto。
 */
export function useFreeFocus(target: MaybeRefOrGetter<HTMLElement | null | undefined>) {
    const inside = (node: EventTarget | null) => node instanceof Node && !!toValue(target)?.contains(node)

    // 焦点从外面移进来：外面元素的 focusout 在捕获阶段拦掉（弹窗靠它拉回焦点），浮层内部互相切换不管
    useEventListener(window, 'focusout', (event: FocusEvent) => {
        if (inside(event.relatedTarget) && !inside(event.target)) {
            event.stopImmediatePropagation()
        }
    }, {capture: true})

    // 焦点落到浮层里：不往 document 冒泡（弹窗在 document 上监听，焦点不在自己里面就拉回去）
    useEventListener(target, 'focusin', (event: FocusEvent) => event.stopPropagation())
}
