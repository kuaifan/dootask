/**
 * 会话列表的行：按分类 / 搜索词从本地会话算出，再追加服务端的搜索结果
 * - 搜索：本地匹配名称、拼音、最后消息；停止输入 600ms 后调 dialog/search，本地没有的结果追加在后面
 *   （u: 开头的是还没有单聊的联系人；命中消息的结果带 search_msg_id，打开时定位）
 * - 标注分类：本地带标注的消息各成一行，再合并 dialog/search/tag 的结果
 * - 其他分类：按显示规则过滤、排序（rules.ts）
 */
import {computed, ref, shallowRef, toValue, watch, type MaybeRefOrGetter} from 'vue'
import {watchDebounced} from '@vueuse/core'
import {get} from '@/api/client'
import {useSystemStore} from '@/system/settings'
import {useDraftStore} from './drafts'
import {inCategory, matchKeyword, type DialogCategory} from './list'
import {useMessageStore} from './messages'
import {currentDialog} from './open'
import {compareDialogs, dialogVisible, isAiBotDialog} from './rules'
import {useDialogStore} from './store'
import type {Dialog} from './types'

export interface DialogRow {
    key: string
    dialog: Dialog
    /** 命中的消息，打开时定位 */
    searchMsgId?: number
    /** 还没有单聊的联系人（搜索结果），打开时按用户打开 */
    userid?: number
    /** 来自服务端搜索 */
    remote?: boolean
}

/** 服务端搜索结果：id 为 u:用户ID 时是联系人 */
type SearchResult = Omit<Dialog, 'id'> & {id: number | string, search_msg_id?: number}

const SEARCH_DELAY = 600

function toRow(item: SearchResult): DialogRow {
    const userid = String(item.id).startsWith('u:') ? Number(String(item.id).slice(2)) : 0
    const msgId = item.search_msg_id
    return {
        key: userid ? `u${userid}` : `${item.id}-${msgId ?? ''}`,
        // 服务端结果字段与会话一致，只有 id 可能是 u:用户ID
        dialog: {...item, id: userid ? 0 : Number(item.id)} as Dialog,
        ...msgId && {searchMsgId: msgId},
        ...userid && {userid},
        remote: true,
    }
}

export function useDialogRows(category: MaybeRefOrGetter<DialogCategory>, keyword: MaybeRefOrGetter<string>) {
    const dialogs = useDialogStore()
    const messages = useMessageStore()
    const drafts = useDraftStore()
    const system = useSystemStore()

    const remote = shallowRef<DialogRow[]>([])
    /** 进行中的请求数 */
    const searching = ref(0)
    /** 停止输入前的等待 */
    const typing = ref(false)

    const sort = (list: Dialog[]) => list.sort((a, b) => compareDialogs(a, b, id => drafts.hasDraftTag(id)))

    const local = computed<DialogRow[]>(() => {
        const key = toValue(keyword)
        const type = toValue(category)
        if (type === 'mark' && !key) {
            return messages.messages.filter(msg => msg.tag).flatMap(msg => {
                const dialog = dialogs.visible.find(({id}) => id === msg.dialog_id)
                return dialog ? [{key: `${dialog.id}-${msg.id}`, dialog: {...dialog, last_msg: msg}, searchMsgId: msg.id}] : []
            })
        }
        const now = Date.now()
        const list = dialogs.visible.filter(dialog => dialogVisible(dialog, currentDialog.id, now)
            && (key ? matchKeyword(dialog, key) : inCategory(dialog, type)))
        return sort(list).map(dialog => ({key: String(dialog.id), dialog}))
    })

    /** 本地已有的不重复显示：联系人按用户、会话按命中的消息（标注按消息） */
    const rows = computed<DialogRow[]>(() => {
        if (!remote.value.length) {
            return local.value
        }
        const userids = new Set(local.value.map(({dialog}) => dialog.dialog_user?.userid).filter(Boolean))
        const msgIds = new Set(local.value.map(({dialog, searchMsgId}) => searchMsgId ?? dialog.last_msg?.id).filter(Boolean))
        const extra = remote.value.filter(row => {
            if (system.appAiHidden && isAiBotDialog(row.dialog)) {
                return false
            }
            if (row.userid) {
                return !userids.has(row.userid)
            }
            return !msgIds.has(row.searchMsgId ?? row.dialog.last_msg?.id)
        })
        return [...local.value, ...extra]
    })

    async function search<T>(path: string, data: Record<string, unknown>, stillValid: () => boolean) {
        searching.value++
        try {
            const result = await get<T[]>(path, data)
            if (stillValid()) {
                remote.value = (result.data as SearchResult[]).map(toRow)
            }
        } catch (error) {
            // 补充结果失败不提示，本地结果照常显示
            console.warn('[dialog]', error)
        } finally {
            searching.value--
        }
    }

    // 换了搜索词或分类：先清掉上次的结果
    watch([() => toValue(keyword), () => toValue(category)], ([key, type]) => {
        remote.value = []
        if (!key && type === 'mark') {
            void search('dialog/search/tag', {}, () => !toValue(keyword) && toValue(category) === 'mark')
        }
    }, {immediate: true})

    // 停止输入前也显示转圈
    watch(() => toValue(keyword), key => {
        typing.value = !!key
    })

    watchDebounced(() => toValue(keyword), key => {
        typing.value = false
        if (key) {
            void search('dialog/search', {key}, () => toValue(keyword) === key)
        }
    }, {debounce: SEARCH_DELAY})

    return {rows, searching: computed(() => typing.value || searching.value > 0)}
}
