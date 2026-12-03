/**
 * AI 机器人会话里，正在打开的分段以外还有没有未读（历史会话快捷项的红点）
 * - 会话未读数为 0 就是没有，不发请求
 * - 否则未读数或打开的分段变了，停顿 500ms 后拉最近活动的分段（dialog/session/list），把没打开的分段的未读加起来；
 *   有未读的分段最近有消息，排在前面
 */
import {ref, toValue, type MaybeRefOrGetter, type Ref} from 'vue'
import {watchDebounced} from '@vueuse/core'
import {get} from '@/api/client'
import type {Dialog} from './types'

const PAGE_SIZE = 50

interface SessionUnread {
    is_open: number
    unread: number
}

export function useOtherSessionUnread(source: MaybeRefOrGetter<Dialog | undefined>, enabled: MaybeRefOrGetter<boolean>): Ref<boolean> {
    const has = ref(false)
    let seq = 0
    watchDebounced(() => {
        const dialog = toValue(source)
        return [toValue(enabled), dialog?.id, dialog?.unread ?? 0, dialog?.session_id] as const
    }, async ([on, dialogId, unread]) => {
        const current = ++seq
        if (!on || !dialogId || unread === 0) {
            has.value = false
            return
        }
        try {
            const {data} = await get<{data: SessionUnread[]}>('dialog/session/list', {dialog_id: dialogId, page: 1, pagesize: PAGE_SIZE})
            if (current === seq) {
                has.value = data.data.some(item => !item.is_open && item.unread > 0)
            }
        } catch (error) {
            console.warn('[dialog]', error)
        }
    }, {debounce: 500, immediate: true})
    return has
}
