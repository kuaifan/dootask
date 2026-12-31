import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {mount} from '@vue/test-utils'
import {createPinia, setActivePinia} from 'pinia'
import {defineComponent, h, KeepAlive, nextTick, ref} from 'vue'
import {useDraftStore} from '../drafts'
import type {Dialog} from '../types'
import ChatInput from './ChatInput.vue'

vi.mock('@/storage/idb', () => ({idbGet: vi.fn(() => Promise.resolve(undefined)), idbSet: vi.fn(), idbSaveLater: vi.fn()}))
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
vi.mock('./emoji-data', () => ({
    loadEmojiData: () => Promise.resolve(),
    matchQuickStickers: () => [],
    quickKeyword: () => '',
    stickerHtml: () => '',
}))
vi.mock('./recorder', () => ({
    formatRecordDuration: () => '00:00',
    useRecorder: () => ({
        supported: ref(false),
        state: ref('stop'),
        duration: ref(0),
        waveElement: ref(null),
        start: () => false,
        stop: vi.fn(),
    }),
}))

const DIALOG = {id: 10, type: 'group', name: '研发群'} as Dialog

function mountKeptAliveInput() {
    const active = ref(true)
    const Host = defineComponent({
        setup() {
            return () => h(KeepAlive, null, {
                default: () => active.value
                    ? h(ChatInput, {dialogId: 10, dialog: DIALOG})
                    : h('div', {class: 'other-page'}),
            })
        },
    })
    const wrapper = mount(Host, {
        global: {
            stubs: {
                DooPopover: {template: '<div><slot /></div>'},
                EmojiPanel: true,
                FormatTools: true,
                MentionList: true,
                RecordConvert: true,
                UserName: true,
                Teleport: true,
            },
            directives: {
                tooltip: {},
            },
        },
    })
    return {wrapper, active}
}

describe('ChatInput KeepAlive 草稿同步', () => {
    beforeEach(() => {
        vi.useFakeTimers()
        setActivePinia(createPinia())
    })

    afterEach(() => {
        vi.useRealTimers()
        vi.restoreAllMocks()
    })

    it('切离 KeepAlive 后在浮窗写入草稿，切回同会话时 onActivated 立即同步草稿且不重复写盘', async () => {
        const drafts = useDraftStore()
        const {wrapper, active} = mountKeptAliveInput()
        const editorText = () => wrapper.find('.ProseMirror').text()

        expect(editorText()).toBe('')

        // 切到其他页面（ChatInput 被 KeepAlive 缓存，未卸载）
        active.value = false
        await nextTick()

        // 模拟在浮窗 DialogModal 输入草稿（即使仍在防抖队列尚未落盘）
        drafts.saveDraft(10, '<p>浮窗里刚输入的草稿</p>')
        const saveSpy = vi.spyOn(drafts, 'saveDraft')

        // 切回消息页（draftKey 仍是 10，触发 onActivated）
        active.value = true
        await nextTick()

        expect(editorText()).toBe('浮窗里刚输入的草稿')
        expect(saveSpy).not.toHaveBeenCalled()

        // 再次切离、外部清空草稿（如在浮窗发出消息）后再切回 → 编辑器同步清空
        active.value = false
        await nextTick()
        drafts.saveDraft(10, '', true)
        saveSpy.mockClear()

        active.value = true
        await nextTick()
        expect(editorText()).toBe('')
        expect(saveSpy).not.toHaveBeenCalled()

        wrapper.unmount()
    })

    it('切离后再切回但草稿未变化时，不误覆盖也不触发重复写入', async () => {
        const drafts = useDraftStore()
        drafts.saveDraft(10, '<p>保留原草稿</p>', true)
        const {wrapper, active} = mountKeptAliveInput()
        expect(wrapper.find('.ProseMirror').text()).toBe('保留原草稿')

        const saveSpy = vi.spyOn(drafts, 'saveDraft')
        active.value = false
        await nextTick()
        active.value = true
        await nextTick()

        expect(wrapper.find('.ProseMirror').text()).toBe('保留原草稿')
        expect(saveSpy).not.toHaveBeenCalled()

        wrapper.unmount()
    })
})
