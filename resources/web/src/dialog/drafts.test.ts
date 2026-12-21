import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {useDraftStore} from './drafts'

vi.mock('@/storage/idb', () => ({idbGet: vi.fn(), idbSet: vi.fn(), idbSaveLater: vi.fn()}))
vi.mock('@/app/window-sync', () => ({
    putRecords: (list: {value: {id: unknown}[]}, items: {id: unknown}[]) => {
        for (const item of items) {
            const index = list.value.findIndex(entry => entry.id === item.id)
            if (index > -1) {
                list.value[index] = item
            } else {
                list.value.push(item)
            }
        }
    },
    removeRecords: (list: {value: {id: unknown}[]}, ids: unknown[]) => {
        list.value = list.value.filter(entry => !ids.includes(entry.id))
    },
    windowSync: () => ({
        putDraft: vi.fn(),
        putQuote: vi.fn(),
        removeQuote: vi.fn(),
        putWithdraw: vi.fn(),
        removeWithdraw: vi.fn(),
    }),
}))

beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
})

afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
})

describe('useDraftStore.flushDraft', () => {
    it('未到防抖时间时 flushDraft 立即把待写入草稿落盘，避免切到消息页读到空草稿', () => {
        const store = useDraftStore()
        store.saveDraft(10, '<p>还没发出去的字</p>')
        expect(store.draft(10)).toBeUndefined()

        store.flushDraft(10)
        expect(store.draft(10)?.content).toBe('<p>还没发出去的字</p>')
    })

    it('不传参数时 flushDraft 冲刷所有待写入草稿', () => {
        const store = useDraftStore()
        store.saveDraft(10, '<p>草稿A</p>')
        store.saveDraft(20, '<p>草稿B</p>')

        store.flushDraft()
        expect(store.draft(10)?.content).toBe('<p>草稿A</p>')
        expect(store.draft(20)?.content).toBe('<p>草稿B</p>')
    })

    it('已经 flush 过的草稿再次 flushDraft 是安全空操作，不会覆盖后续新内容', () => {
        const store = useDraftStore()
        store.saveDraft(10, '<p>旧内容</p>')
        store.flushDraft(10)
        store.saveDraft(10, '<p>新内容</p>', true)

        store.flushDraft(10)
        expect(store.draft(10)?.content).toBe('<p>新内容</p>')
    })
})
