/**
 * 会话的输入状态：草稿、回复 / 编辑引用、撤回后重新编辑（存 IndexedDB，与旧版同样的键）
 * - 草稿：每个会话一份，停止输入 600ms 后写入（清空时立即写）；会话列表的「草稿」标签在打开中的会话里不跟着变，
 *   关闭会话时（tagDraft）才更新，免得边打字列表边跳
 * - 引用：每个会话一条，类型为回复或编辑；编辑时暂存原输入内容（stash），结束编辑后放回
 * - 撤回：自己撤回的文本消息在本地保留 5 分钟，用来显示「重新编辑」
 * - 三者的写入同步到其他窗口（Electron，见 app/window-sync.ts）；收到的草稿按本窗口是否打开着该会话重算标签；
 *   页面关闭前把还在等的草稿立即写入（子窗口关闭时草稿不丢）
 */
import {defineStore} from 'pinia'
import {ref} from 'vue'
import {useEventListener} from '@vueuse/core'
import {onCacheRead} from '@/app/cache'
import {putRecords, removeRecords, windowSync} from '@/app/window-sync'
import {idbGet, idbSaveLater} from '@/storage/idb'
import type {DialogMessage} from './types'
import {viewingDialogIds} from './viewing'

/** 会话 ID；任务还没有会话时为 t_任务ID（任务详情的输入框） */
export type DraftKey = number | string

export interface DialogDraft {
    id: DraftKey
    content: string
    time: number
    /** 会话列表显示「草稿」 */
    tag: boolean
}

export interface DialogQuote {
    /** 会话 ID */
    id: number
    type: 'reply' | 'update'
    content: DialogMessage
    /** 编辑消息前的输入内容 */
    stash?: string
    time: number
}

export interface DialogWithdraw {
    /** 被撤回的消息 ID */
    id: number
    dialog_id: number
    prev_id?: number
    msg: {type?: string, text: string}
    time: number
}

declare module '@/storage/idb' {
    interface IdbSchema {
        dialogDrafts: DialogDraft[]
        dialogQuotes: DialogQuote[]
        dialogWithdraws: DialogWithdraw[]
    }
}

const DRAFT_DELAY = 600
export const WITHDRAW_EXPIRE = 5 * 60 * 1000

/** 去掉首尾的空段落 */
export function trimEmptyLines(content: string): string {
    return content
        .replace(/^(<p>\s*<\/p>)+|(<p>\s*<\/p>)+$/gi, '')
        .replace(/^(<p><br\/*><\/p>)+|(<p><br\/*><\/p>)+$/gi, '')
}

export const useDraftStore = defineStore('dialogDrafts', () => {
    const drafts = ref<DialogDraft[]>([])
    const quotes = ref<DialogQuote[]>([])
    const withdraws = ref<DialogWithdraw[]>([])
    const draftTimers = new Map<DraftKey, ReturnType<typeof setTimeout>>()
    const withdrawTimers = new Map<number, ReturnType<typeof setTimeout>>()

    const persistDrafts = () => idbSaveLater('dialogDrafts', drafts.value)
    const persistQuotes = () => idbSaveLater('dialogQuotes', quotes.value)
    const persistWithdraws = () => idbSaveLater('dialogWithdraws', withdraws.value)

    const remote = windowSync('dialogDrafts', {
        putDraft(item: DialogDraft) {
            putRecords(drafts, [{...item, tag: draftTag(item.id, item.content)}])
            persistDrafts()
        },
        putQuote(item: DialogQuote) {
            putRecords(quotes, [item])
            persistQuotes()
        },
        removeQuote(id: number) {
            removeRecords(quotes, [id])
            persistQuotes()
        },
        putWithdraw(item: DialogWithdraw) {
            putRecords(withdraws, [item])
            expireWithdraw(item)
            persistWithdraws()
        },
        removeWithdraw(id: number) {
            clearTimeout(withdrawTimers.get(id))
            withdrawTimers.delete(id)
            removeRecords(withdraws, [id])
            persistWithdraws()
        },
    })

    function draft(id: DraftKey): DialogDraft | undefined {
        return drafts.value.find(item => item.id === id)
    }

    /** 会话列表是否显示「草稿」 */
    function hasDraftTag(id: DraftKey): boolean {
        return !!draft(id)?.tag
    }

    /** 打开中的会话保持原标签，否则有内容就显示 */
    function draftTag(id: DraftKey, content: string): boolean {
        return typeof id === 'number' && viewingDialogIds.value.includes(id) ? draft(id)?.tag ?? false : !!content
    }

    function writeDraft(id: DraftKey, value: string) {
        const content = trimEmptyLines(value)
        if (!draft(id) && !content) {
            return
        }
        const item = {id, content, time: Date.now(), tag: draftTag(id, content)}
        putRecords(drafts, [item])
        persistDrafts()
        remote.putDraft(item)
    }

    const pendingDrafts = new Map<DraftKey, string>()

    function saveDraft(id: DraftKey, content: string, immediate = false) {
        clearTimeout(draftTimers.get(id))
        draftTimers.delete(id)
        pendingDrafts.delete(id)
        if (immediate || !content) {
            writeDraft(id, content)
            return
        }
        pendingDrafts.set(id, content)
        draftTimers.set(id, setTimeout(() => {
            draftTimers.delete(id)
            pendingDrafts.delete(id)
            writeDraft(id, content)
        }, DRAFT_DELAY))
    }

    function flushDraft(id?: DraftKey) {
        if (id !== undefined) {
            const content = pendingDrafts.get(id)
            if (content === undefined) {
                return
            }
            clearTimeout(draftTimers.get(id))
            draftTimers.delete(id)
            pendingDrafts.delete(id)
            writeDraft(id, content)
            return
        }
        for (const key of [...pendingDrafts.keys()]) {
            flushDraft(key)
        }
    }

    useEventListener(window, 'pagehide', () => flushDraft())

    /** 关闭会话时更新「草稿」标签 */
    function tagDraft(id: DraftKey) {
        const item = draft(id)
        if (item && item.tag !== !!item.content) {
            item.tag = !!item.content
            persistDrafts()
            remote.putDraft(item)
        }
    }

    function quote(id: number): DialogQuote | undefined {
        return quotes.value.find(item => item.id === id)
    }

    function saveQuote(data: Omit<DialogQuote, 'time'>) {
        const item = {...data, time: Date.now()}
        const index = quotes.value.findIndex(({id}) => id === data.id)
        if (index > -1) {
            quotes.value[index] = item
        } else {
            quotes.value.push(item)
        }
        persistQuotes()
        remote.putQuote(item)
    }

    function removeQuote(id: number) {
        const before = quotes.value.length
        quotes.value = quotes.value.filter(item => item.id !== id)
        if (quotes.value.length !== before) {
            persistQuotes()
            remote.removeQuote(id)
        }
    }

    function expireWithdraw(item: DialogWithdraw) {
        clearTimeout(withdrawTimers.get(item.id))
        withdrawTimers.set(item.id, setTimeout(() => removeWithdraw(item.id), Math.max(0, item.time + WITHDRAW_EXPIRE - Date.now())))
    }

    /** 记下撤回的消息（撤回失败时调 removeWithdraw 移除） */
    function saveWithdraw(data: Omit<DialogWithdraw, 'time'>) {
        const item = {...data, time: Date.now()}
        withdraws.value = [...withdraws.value.filter(({id}) => id !== item.id), item]
        expireWithdraw(item)
        persistWithdraws()
        remote.putWithdraw(item)
    }

    function removeWithdraw(id: number) {
        clearTimeout(withdrawTimers.get(id))
        withdrawTimers.delete(id)
        const before = withdraws.value.length
        withdraws.value = withdraws.value.filter(item => item.id !== id)
        if (withdraws.value.length !== before) {
            persistWithdraws()
            remote.removeWithdraw(id)
        }
    }

    async function restore(): Promise<void> {
        draftTimers.forEach(timer => clearTimeout(timer))
        draftTimers.clear()
        pendingDrafts.clear()
        withdrawTimers.forEach(timer => clearTimeout(timer))
        withdrawTimers.clear()
        const [draftList, quoteList, withdrawList] = await Promise.all([
            idbGet('dialogDrafts'), idbGet('dialogQuotes'), idbGet('dialogWithdraws'),
        ])
        drafts.value = (draftList ?? []).filter(item => item.content).map(item => ({...item, tag: true}))
        quotes.value = quoteList ?? []
        const now = Date.now()
        withdraws.value = (withdrawList ?? []).filter(item => now - item.time < WITHDRAW_EXPIRE)
        withdraws.value.forEach(expireWithdraw)
        if (withdraws.value.length !== (withdrawList ?? []).length) {
            persistWithdraws()
        }
    }

    return {
        drafts, quotes, withdraws,
        draft, hasDraftTag, saveDraft, flushDraft, tagDraft,
        quote, saveQuote, removeQuote,
        saveWithdraw, removeWithdraw, restore,
    }
})

onCacheRead(() => useDraftStore().restore(), 'dialog')
