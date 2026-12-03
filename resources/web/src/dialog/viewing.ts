/**
 * 正在看的会话：打开的会话窗口挂载期间登记，最后打开的那个算"正在看"（消息通知据此跳过该会话）
 */
import {computed, onScopeDispose, shallowReactive, toValue, type MaybeRefOrGetter} from 'vue'

const opened = shallowReactive<MaybeRefOrGetter<number>[]>([])

/** 打开中的会话 ID */
export const viewingDialogIds = computed(() => opened.map(item => toValue(item)))

/** 最后打开的会话 ID，没有为 0 */
export const viewingDialogId = computed(() => opened.length ? toValue(opened[opened.length - 1]!) : 0)

/** 会话窗口里调用：组件卸载时自动注销 */
export function useViewingDialog(dialogId: MaybeRefOrGetter<number>): void {
    opened.push(dialogId)
    onScopeDispose(() => {
        const index = opened.indexOf(dialogId)
        if (index > -1) {
            opened.splice(index, 1)
        }
    })
}
