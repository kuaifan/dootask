import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {effectScope} from 'vue'
import {createPinia, setActivePinia} from 'pinia'
import {get, post} from '@/api/client'
import {useUserStore} from '@/user/store'
import {useDraftStore, WITHDRAW_EXPIRE} from './drafts'
import {applyMessageChange} from './message-change'
import {MESSAGE_KEEP, useMessageStore} from './messages'
import {useDialogStore} from './store'
import type {Dialog, DialogMessage} from './types'
import {useViewingDialog} from './viewing'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
    post: vi.fn(),
}))

const memory = new Map<string, unknown>()
vi.mock('@/storage/idb', () => ({
    idbGet: vi.fn(async (key: string) => memory.get(key)),
    idbSet: vi.fn(async (key: string, value: unknown) => {
        memory.set(key, value)
    }),
    idbSaveLater: vi.fn((key: string, value: unknown) => {
        memory.set(key, value)
    }),
    idbWhenSaved: vi.fn(async () => {}),
}))

const d = (id: number, extra: Partial<Dialog> = {}): Dialog => ({id, type: 'group', name: `会话${id}`, ...extra})
const m = (id: number, extra: Partial<DialogMessage> = {}): DialogMessage => ({id, dialog_id: 1, userid: 2, ...extra})

beforeEach(() => {
    setActivePinia(createPinia())
    memory.clear()
    const user = useUserStore()
    user.info = {...user.info, userid: 1, token: 't'}
})

afterEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
})

describe('会话列表', () => {
    it('save：新会话默认群聊，已有的按规则合并', () => {
        const dialogs = useDialogStore()
        dialogs.save({id: 1, name: 'A', last_force: true})
        expect(dialogs.find(1)).toEqual({id: 1, type: 'group', name: 'A'})
        dialogs.save({id: 1, unread: 2})
        expect(dialogs.find(1)).toMatchObject({name: 'A', unread: 2})
    })

    it('forget：会话和它的消息一起删掉', () => {
        const dialogs = useDialogStore()
        const messages = useMessageStore()
        dialogs.save([d(1), d(2)])
        messages.save([m(1), m(2, {dialog_id: 2})])
        dialogs.forget([1])
        expect(dialogs.dialogs.map(({id}) => id)).toEqual([2])
        expect(messages.messages.map(({id}) => id)).toEqual([2])
    })

    it('load：翻页直到没有下一页，删除服务端返回的已删 ID，第 1 页后拉最新消息', async () => {
        const dialogs = useDialogStore()
        dialogs.save(d(9))
        vi.mocked(get).mockImplementation(async (path, data) => {
            if (path === 'dialog/lists') {
                const page = (data as {page: number}).page
                return {msg: '', data: page === 1
                    ? {data: [d(1)], total: 2, current_page: 1, next_page_url: 'next', deleted_id: [9]}
                    : {data: [d(2)], total: 2, current_page: 2, next_page_url: null}}
            }
            return {msg: '', data: []}
        })
        vi.mocked(post).mockResolvedValue({msg: '', data: {data: [m(5)]}})
        await dialogs.load()
        expect(dialogs.dialogs.map(({id}) => id).sort()).toEqual([1, 2])
        expect(vi.mocked(get).mock.calls.filter(([path]) => path === 'dialog/lists')).toHaveLength(2)
        expect(post).toHaveBeenCalledWith('dialog/msg/latest', {dialogs: [{id: 1, latest_id: 0}], take: MESSAGE_KEEP})
        expect(get).toHaveBeenCalledWith('dialog/beyond', expect.anything())
    })

    it('load：同时只跑一次', async () => {
        const dialogs = useDialogStore()
        vi.mocked(get).mockResolvedValue({msg: '', data: {data: [], total: 0, current_page: 1}})
        await Promise.all([dialogs.load(), dialogs.load()])
        expect(vi.mocked(get).mock.calls.filter(([path]) => path === 'dialog/lists')).toHaveLength(1)
    })

    it('updateLastMsg：更新最后消息和分类标记，本地没有时补拉', () => {
        const dialogs = useDialogStore()
        dialogs.save(d(1))
        dialogs.updateLastMsg(m(3, {mtype: 'image', link: 1, created_at: '2026-11-10 10:00:00'}))
        expect(dialogs.find(1)).toMatchObject({last_at: '2026-11-10 10:00:00', has_image: true, has_link: true})
        expect(dialogs.find(1)?.last_msg?.id).toBe(3)
        vi.mocked(get).mockResolvedValue({msg: '', data: d(7)})
        dialogs.updateLastMsg(m(4, {dialog_id: 7}))
        expect(get).toHaveBeenCalledWith('dialog/one', {dialog_id: 7}, {spinner: undefined})
    })
})

describe('消息缓存', () => {
    it('保留本地已读时间', () => {
        const messages = useMessageStore()
        messages.save(m(1, {read_at: '2026-11-10 10:00:00'}))
        messages.save(m(1, {read_at: null, emoji: []}))
        expect(messages.find(1)).toMatchObject({read_at: '2026-11-10 10:00:00', emoji: []})
    })

    it('别人发的未读消息更新 unread_one；正在看的会话不更新', () => {
        const dialogs = useDialogStore()
        const messages = useMessageStore()
        dialogs.save([d(1), d(2)])
        messages.save([m(8), m(6), m(7, {userid: 1})])
        expect(dialogs.find(1)?.unread_one).toBe(6)
        const scope = effectScope()
        scope.run(() => useViewingDialog(2))
        messages.save(m(9, {dialog_id: 2}))
        expect(dialogs.find(2)?.unread_one).toBeUndefined()
        scope.stop()
    })

    it('是会话最后一条时同步更新 last_msg', () => {
        const dialogs = useDialogStore()
        const messages = useMessageStore()
        dialogs.save(d(1, {last_msg: m(5, {msg: {text: '旧'}})}))
        messages.save(m(5, {msg: {text: '改过'}, read_at: 'x'}))
        expect(dialogs.find(1)?.last_msg?.msg).toEqual({text: '改过'})
    })

    it('forget：被回复数减一，删掉对应待办和置顶', () => {
        const messages = useMessageStore()
        messages.save([m(1, {reply_num: 2}), m(2, {reply_id: 1})])
        messages.saveTodos([{id: 1, dialog_id: 1, msg_id: 2}])
        messages.saveTop(m(2))
        messages.forget([2])
        expect(messages.find(1)?.reply_num).toBe(1)
        expect(messages.todos).toEqual([])
        expect(messages.tops).toEqual([])
    })

    it('leave：只保留最新的若干条', () => {
        const messages = useMessageStore()
        messages.save(Array.from({length: MESSAGE_KEEP + 5}, (_, i) => m(i + 1, {read_at: 'x'})))
        messages.leave(1)
        expect(messages.messages).toHaveLength(MESSAGE_KEEP)
        expect(Math.min(...messages.messages.map(({id}) => id))).toBe(6)
    })

    it('loadTodos：指定会话时更新待办数并替换', async () => {
        const dialogs = useDialogStore()
        const messages = useMessageStore()
        dialogs.save(d(1))
        messages.saveTodos([{id: 1, dialog_id: 1, msg_id: 1}, {id: 2, dialog_id: 2, msg_id: 2}])
        vi.mocked(get).mockResolvedValue({msg: '', data: [{id: 3, dialog_id: 1, msg_id: 3}]})
        await messages.loadTodos(1)
        expect(dialogs.find(1)?.todo_num).toBe(1)
        expect(messages.todos.map(({id}) => id)).toEqual([2, 3])
    })
})

describe('草稿、引用、撤回', () => {
    it('草稿 600ms 后写入，清空立即写；打开中的会话标签不变，关闭时更新', () => {
        vi.useFakeTimers()
        const drafts = useDraftStore()
        drafts.saveDraft(1, '<p>你好</p>')
        expect(drafts.draft(1)).toBeUndefined()
        vi.advanceTimersByTime(600)
        expect(drafts.draft(1)).toMatchObject({content: '<p>你好</p>', tag: true})

        const scope = effectScope()
        scope.run(() => useViewingDialog(1))
        drafts.saveDraft(1, '')
        expect(drafts.draft(1)).toMatchObject({content: '', tag: true})
        drafts.tagDraft(1)
        expect(drafts.hasDraftTag(1)).toBe(false)
        scope.stop()
    })

    it('去掉首尾空段落', () => {
        const drafts = useDraftStore()
        drafts.saveDraft(1, '<p></p><p>内容</p><p><br></p>', true)
        expect(drafts.draft(1)?.content).toBe('<p>内容</p>')
    })

    it('引用每个会话一条', () => {
        const drafts = useDraftStore()
        drafts.saveQuote({id: 1, type: 'reply', content: m(1)})
        drafts.saveQuote({id: 1, type: 'update', content: m(2), stash: '原内容'})
        expect(drafts.quotes).toHaveLength(1)
        expect(drafts.quote(1)).toMatchObject({type: 'update', stash: '原内容'})
        drafts.removeQuote(1)
        expect(drafts.quote(1)).toBeUndefined()
    })

    it('撤回记录 5 分钟后过期', () => {
        vi.useFakeTimers()
        const drafts = useDraftStore()
        drafts.saveWithdraw({id: 5, dialog_id: 1, msg: {text: '撤回的'}})
        expect(drafts.withdraws).toHaveLength(1)
        vi.advanceTimersByTime(WITHDRAW_EXPIRE)
        expect(drafts.withdraws).toHaveLength(0)
    })

    it('restore：丢掉空草稿和过期撤回，草稿都显示标签', async () => {
        const now = Date.now()
        memory.set('dialogDrafts', [{id: 1, content: 'a', time: now, tag: false}, {id: 2, content: '', time: now, tag: false}])
        memory.set('dialogWithdraws', [
            {id: 1, dialog_id: 1, msg: {text: 'a'}, time: now - WITHDRAW_EXPIRE - 1},
            {id: 2, dialog_id: 1, msg: {text: 'b'}, time: now},
        ])
        const drafts = useDraftStore()
        await drafts.restore()
        expect(drafts.drafts).toEqual([{id: 1, content: 'a', time: now, tag: true}])
        expect(drafts.withdraws.map(({id}) => id)).toEqual([2])
    })
})

describe('applyMessageChange', () => {
    it('原消息合并更新，新增的系统消息（单条或数组）追加并以最后一条为会话最后消息', () => {
        const dialogs = useDialogStore()
        const messages = useMessageStore()
        dialogs.save(d(1))
        messages.save(m(1, {type: 'text'}))
        applyMessageChange({update: m(1, {todo: 1}), add: [m(2, {type: 'todo'}), m(3, {type: 'todo'})]})
        expect(messages.find(1)).toMatchObject({type: 'text', todo: 1})
        expect(messages.find(2)).toBeDefined()
        expect(dialogs.find(1)?.last_msg?.id).toBe(3)
        applyMessageChange({add: m(4, {type: 'tag'})})
        expect(dialogs.find(1)?.last_msg?.id).toBe(4)
    })

    it('add 为空数组时不动会话', () => {
        const dialogs = useDialogStore()
        dialogs.save(d(1, {last_at: '2026-11-01 00:00:00'}))
        applyMessageChange({update: null, add: []})
        expect(dialogs.find(1)).toMatchObject({last_at: '2026-11-01 00:00:00'})
        expect(get).not.toHaveBeenCalled()
    })
})
