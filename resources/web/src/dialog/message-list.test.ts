import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {effectScope, nextTick, ref, watch} from 'vue'
import {get} from '@/api/client'
import {toast} from '@/ui/toast'
import {useUserStore} from '@/user/store'
import {useMessageList} from './message-list'
import type {MessageType} from './message-rows'
import {useMessageStore} from './messages'
import {useDialogStore} from './store'
import type {DialogMessage} from './types'

vi.mock('@/api/client', () => ({get: vi.fn()}))
vi.mock('@/storage/idb', () => ({idbGet: vi.fn(), idbSet: vi.fn(), idbSaveLater: vi.fn()}))
vi.mock('@/ui/toast', () => ({toast: {warning: vi.fn(), error: vi.fn(), success: vi.fn()}}))

function msg(id: number, extra: Partial<DialogMessage> = {}): DialogMessage {
    return {
        id,
        dialog_id: 7,
        userid: 2,
        type: 'text',
        msg: {text: `m${id}`},
        created_at: '2026-12-09 09:00:00',
        ...extra,
    }
}

beforeEach(() => {
    setActivePinia(createPinia())
    useUserStore().info = {...useUserStore().info, userid: 1, token: 't'}
})

afterEach(() => {
    vi.clearAllMocks()
})

describe('useMessageList.locate', () => {
    it('跨历史分段定位时切到目标分段并跳过重载，成功滚动到目标消息', async () => {
        const dialogs = useDialogStore()
        const messages = useMessageStore()
        dialogs.save({id: 7, type: 'user', name: 'AI 助手', session_id: 20})

        vi.mocked(get).mockImplementation(async (_path, params) => {
            const positionId = (params as {position_id?: number} | undefined)?.position_id
            if (positionId === 101) {
                return {
                    data: {
                        list: [msg(102, {session_id: 10}), msg(101, {session_id: 10}), msg(100, {session_id: 10})],
                        time: 2000,
                        session_id: 10,
                    },
                    msg: '',
                }
            }
            return {
                data: {
                    list: [msg(201, {session_id: 20})],
                    time: 1000,
                    dialog: {id: 7, session_id: 20},
                },
                msg: '',
            }
        })

        const scope = effectScope()
        const type = ref<MessageType>('')
        const sessionWatchReloads = vi.fn()
        const list = scope.run(() => {
            const state = useMessageList(() => 7, () => 0, type, () => dialogs.find(7)?.session_id ?? 0)
            watch(() => dialogs.find(7)?.session_id, (next, prev) => {
                if (prev === undefined || next === undefined) {
                    return
                }
                if (state.consumeLocatedSession(next)) {
                    return
                }
                sessionWatchReloads(next)
            })
            return state
        })!

        await vi.waitFor(() => expect(list.prepared.value).toBe(true))
        expect(list.rows.value.map(item => item.id)).toEqual([201])

        const scroll = vi.fn()
        const ok = await list.locate(101, scroll)

        expect(ok).toBe(true)
        expect(dialogs.find(7)?.session_id).toBe(10)
        expect(messages.find(201)).toBeUndefined()
        expect(list.rows.value.map(item => item.id)).toEqual([100, 101, 102])
        expect(scroll).toHaveBeenCalledWith(101)
        expect(sessionWatchReloads).not.toHaveBeenCalled()
        expect(toast.warning).not.toHaveBeenCalled()

        // 后续手动切分段仍会正常触发重载
        dialogs.save({id: 7, session_id: 20})
        await nextTick()
        expect(sessionWatchReloads).toHaveBeenCalledWith(20)

        scope.stop()
    })

    it('目标消息不存在或所在分段已删除时给出轻提示并返回 false', async () => {
        const dialogs = useDialogStore()
        dialogs.save({id: 7, type: 'user', name: 'AI 助手', session_id: 20})
        vi.mocked(get).mockResolvedValue({
            data: {list: [msg(201, {session_id: 20})], time: 1000},
            msg: '',
        })

        const scope = effectScope()
        const type = ref<MessageType>('')
        const list = scope.run(() => useMessageList(() => 7, () => 0, type, () => dialogs.find(7)?.session_id ?? 0))!
        await vi.waitFor(() => expect(list.prepared.value).toBe(true))

        const scroll = vi.fn()
        const ok = await list.locate(999, scroll)

        expect(ok).toBe(false)
        expect(scroll).not.toHaveBeenCalled()
        expect(toast.warning).toHaveBeenCalledWith('消息不存在或所在会话已删除')
        scope.stop()
    })

    it('普通会话里消息不存在时提示消息不存在或已被删除', async () => {
        const dialogs = useDialogStore()
        dialogs.save({id: 7, type: 'group', name: '项目群'})
        vi.mocked(get).mockResolvedValue({
            data: {list: [msg(201)], time: 1000},
            msg: '',
        })

        const scope = effectScope()
        const type = ref<MessageType>('')
        const list = scope.run(() => useMessageList(() => 7, () => 0, type, () => dialogs.find(7)?.session_id ?? 0))!
        await vi.waitFor(() => expect(list.prepared.value).toBe(true))

        const ok = await list.locate(999, vi.fn())
        expect(ok).toBe(false)
        expect(toast.warning).toHaveBeenCalledWith('消息不存在或已被删除')
        scope.stop()
    })
})
