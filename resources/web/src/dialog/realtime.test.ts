import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {get} from '@/api/client'
import {useUserStore} from '@/user/store'
import {useMessageStore} from './messages'
import {notifyMessage} from './notify'
import {handleDialogPush} from './realtime'
import {useDialogStore} from './store'
import type {Dialog, DialogMessage} from './types'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
}))
vi.mock('@/storage/idb', () => ({idbGet: vi.fn(), idbSet: vi.fn(), idbSaveLater: vi.fn()}))
vi.mock('./notify', () => ({notifyMessage: vi.fn()}))

const d = (id: number, extra: Partial<Dialog> = {}): Dialog => ({id, type: 'group', name: `会话${id}`, ...extra})
const m = (id: number, extra: Partial<DialogMessage> = {}) => ({
    id, dialog_id: 1, dialog_type: 'group' as const, userid: 2, type: 'text', msg: {text: `消息${id}`}, created_at: '2026-11-16 10:00:00', ...extra,
})

beforeEach(() => {
    setActivePinia(createPinia())
    const user = useUserStore()
    user.info = {...user.info, userid: 1, token: 't'}
})

afterEach(() => {
    vi.clearAllMocks()
    vi.useRealTimers()
})

describe('add / chat', () => {
    it('别人发的新消息：未读加一、@我 时提及加一、更新最后消息并通知', () => {
        useDialogStore().save(d(1, {unread: 2, mention: 0}))
        handleDialogPush({mode: 'add', silence: 0, data: {...m(10), mention: 1, user_ms: 100}})
        const dialog = useDialogStore().find(1)!
        expect(dialog.unread).toBe(3)
        expect(dialog.mention).toBe(1)
        expect(dialog.last_msg?.id).toBe(10)
        expect(useMessageStore().find(10)).toBeTruthy()
        expect(notifyMessage).toHaveBeenCalledWith(expect.objectContaining({id: 10}), false)
    })

    it('自己发的不加未读；本地已有的不重复计数', () => {
        useDialogStore().save(d(1, {unread: 0}))
        handleDialogPush({mode: 'add', silence: 1, data: m(10, {userid: 1})})
        expect(useDialogStore().find(1)?.unread).toBe(0)
        expect(notifyMessage).toHaveBeenCalledWith(expect.objectContaining({id: 10}), true)
        handleDialogPush({mode: 'add', data: m(11)})
        handleDialogPush({mode: 'add', data: m(11)})
        expect(useDialogStore().find(1)?.unread).toBe(1)
        expect(notifyMessage).toHaveBeenCalledTimes(2)
    })

    it('回复消息时被回复的消息回复数加一', () => {
        useMessageStore().save(m(5, {reply_num: 1}))
        handleDialogPush({mode: 'chat', data: m(10, {reply_id: 5})})
        expect(useMessageStore().find(5)?.reply_num).toBe(2)
    })

    it('chat 只存消息：不加未读、不通知、不改最后消息', () => {
        useDialogStore().save(d(1, {unread: 0}))
        handleDialogPush({mode: 'chat', data: m(10)})
        expect(useMessageStore().find(10)).toBeTruthy()
        expect(useDialogStore().find(1)?.unread).toBe(0)
        expect(useDialogStore().find(1)?.last_msg).toBeUndefined()
        expect(notifyMessage).not.toHaveBeenCalled()
    })
})

describe('update / readed', () => {
    it('只更新本地已有的消息，还没到的稍后再找', () => {
        vi.useFakeTimers()
        handleDialogPush({mode: 'readed', data: {id: 10, percentage: 50}})
        useMessageStore().save(m(10, {percentage: 0}))
        vi.advanceTimersByTime(500)
        expect(useMessageStore().find(10)?.percentage).toBe(50)
    })

    it('最多再找 5 次', () => {
        vi.useFakeTimers()
        handleDialogPush({mode: 'update', data: {id: 10, modify: 1}})
        vi.advanceTimersByTime(500 * 5)
        useMessageStore().save(m(10))
        vi.advanceTimersByTime(500 * 5)
        expect(useMessageStore().find(10)?.modify).toBeUndefined()
    })

    it('带了 todo 时重拉会话待办', () => {
        vi.mocked(get).mockResolvedValue({data: [], msg: ''})
        useMessageStore().save(m(10))
        handleDialogPush({mode: 'update', data: {id: 10, todo: 1}})
        expect(get).toHaveBeenCalledWith('dialog/todo', {dialog_id: 1})
    })
})

describe('delete', () => {
    it('删除消息并强制覆盖会话的最后消息', async () => {
        useDialogStore().save(d(1, {last_msg: m(10), last_at: '2026-11-16 10:00:00'}))
        useMessageStore().save([m(9, {created_at: '2026-11-16 09:00:00'}), m(10)])
        handleDialogPush({mode: 'delete', data: {id: 10, dialog_id: 1, last_msg: m(9, {created_at: '2026-11-16 09:00:00'})}})
        await vi.waitFor(() => expect(useDialogStore().find(1)?.last_msg?.id).toBe(9))
        expect(useDialogStore().find(1)?.last_at).toBe('2026-11-16 09:00:00')
        expect(useMessageStore().find(10)).toBeUndefined()
    })

    it('要更新未读时先拉未读数', async () => {
        vi.mocked(get).mockResolvedValue({data: {id: 1, unread: 0, mention: 0}, msg: ''})
        useDialogStore().save(d(1, {unread: 1, mention: 1}))
        handleDialogPush({mode: 'delete', data: {id: 10, dialog_id: 1, last_msg: null, update_read: 1}})
        expect(get).toHaveBeenCalledWith('dialog/msg/unread', {dialog_id: 1})
        await vi.waitFor(() => expect(useDialogStore().find(1)?.unread).toBe(0))
        expect(useDialogStore().find(1)?.last_msg).toBeNull()
    })

    it('会话有待办时重拉待办', () => {
        vi.mocked(get).mockResolvedValue({data: [], msg: ''})
        useDialogStore().save([d(1, {todo_num: 1}), d(2)])
        handleDialogPush({mode: 'delete', data: {id: 10, dialog_id: 1, last_msg: null}})
        handleDialogPush({mode: 'delete', data: {id: 11, dialog_id: 2, last_msg: null}})
        expect(get).toHaveBeenCalledTimes(1)
        expect(get).toHaveBeenCalledWith('dialog/todo', {dialog_id: 1})
    })
})

describe('群组', () => {
    it('groupUpdate 只更新本地已有的会话', () => {
        useDialogStore().save(d(1))
        handleDialogPush({mode: 'groupUpdate', data: {id: 1, owner_id: 3, deputy_ids: [2]}})
        handleDialogPush({mode: 'groupUpdate', data: {id: 2, people: 5}})
        expect(useDialogStore().find(1)).toMatchObject({owner_id: 3, deputy_ids: [2]})
        expect(useDialogStore().find(2)).toBeUndefined()
    })

    it('groupExit / groupDelete 移除会话和它的消息', () => {
        useDialogStore().save([d(1), d(2)])
        useMessageStore().save(m(10))
        handleDialogPush({mode: 'groupExit', data: {id: 1}})
        handleDialogPush({mode: 'groupDelete', data: {id: 2}})
        expect(useDialogStore().dialogs).toEqual([])
        expect(useMessageStore().find(10)).toBeUndefined()
    })

    it('groupAdd / groupJoin / groupRestore 拉一次会话', async () => {
        vi.mocked(get).mockResolvedValue({data: d(3), msg: ''})
        handleDialogPush({mode: 'groupJoin', data: {id: 3}})
        expect(get).toHaveBeenCalledWith('dialog/one', {dialog_id: 3}, {spinner: undefined})
        await vi.waitFor(() => expect(useDialogStore().find(3)).toBeTruthy())
    })
})

describe('updateTopMsg', () => {
    it('更新置顶并拉置顶内容；取消置顶不拉；本地没有的会话不管', () => {
        vi.mocked(get).mockResolvedValue({data: null, msg: ''})
        useDialogStore().save(d(1, {top_msg_id: 5}))
        handleDialogPush({mode: 'updateTopMsg', data: {dialog_id: 1, top_msg_id: 0, top_userid: 0}})
        expect(useDialogStore().find(1)?.top_msg_id).toBe(0)
        expect(get).not.toHaveBeenCalled()
        handleDialogPush({mode: 'updateTopMsg', data: {dialog_id: 1, top_msg_id: 8, top_userid: 1}})
        expect(get).toHaveBeenCalledWith('dialog/msg/topinfo', {dialog_id: 1})
        handleDialogPush({mode: 'updateTopMsg', data: {dialog_id: 2, top_msg_id: 8, top_userid: 1}})
        expect(useDialogStore().find(2)).toBeUndefined()
    })
})
