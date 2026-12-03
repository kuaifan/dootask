/**
 * 正在处理的消息（表情回应、转文字、翻译等）：同一条消息同时只处理一件事
 * - 处理超过 spinnerDelay 后气泡底部的时间换成加载圈（见 views/MessageFoot.vue），快的操作不闪
 * - 处理中再点会提示"正在处理，请稍后再试..."
 */
import {reactive} from 'vue'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'

/** 处理中超过这么久才在气泡上转圈（标注、待办等较慢的操作用） */
export const MESSAGE_SPINNER_DELAY = 600

const busy = new Set<number>()
const loading = reactive(new Set<number>())

export function isMessageLoading(id: number): boolean {
    return loading.has(id)
}

/** 处理某条消息；已在处理时提示并返回 false */
export async function withMessageBusy(id: number, task: () => Promise<unknown>, spinnerDelay = 0): Promise<boolean> {
    if (busy.has(id)) {
        toast.warning($L('正在处理，请稍后再试...'))
        return false
    }
    busy.add(id)
    const timer = setTimeout(() => loading.add(id), spinnerDelay)
    try {
        await task()
    } finally {
        clearTimeout(timer)
        busy.delete(id)
        loading.delete(id)
    }
    return true
}
