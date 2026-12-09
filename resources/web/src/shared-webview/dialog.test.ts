import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {nextTick} from 'vue'
import {ApiError, API_NETWORK_ERROR, get, post} from '@/api/client'
import {useMessageStore} from '@/dialog/messages'
import {useDialogStore} from '@/dialog/store'
import type {DialogMessage} from '@/dialog/types'
import {useUserStore} from '@/user/store'
import {setupSharedWebViewDialog} from './dialog'
import {finishGroups} from './dialog-input'

const shell = vi.hoisted(() => ({
    handlers: {} as Record<string, (params: Record<string, unknown>) => unknown>,
    events: [] as {name: string, data: Record<string, unknown>}[],
}))

vi.mock('./shell', () => ({
    registerShellHandlers: (map: typeof shell.handlers) => {
        Object.assign(shell.handlers, map)
        return () => undefined
    },
    registerShellPreload: () => () => undefined,
    shellEmit: (name: string, data: Record<string, unknown>) => shell.events.push({name, data}),
    shellOpenRoute: vi.fn(() => false),
    shellOpenLayer: vi.fn(),
}))
vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
    post: vi.fn(),
}))
vi.mock('@/microapp/host', () => ({openMicroApp: vi.fn(), microAppState: {apps: []}}))
vi.mock('@/storage/idb', () => ({idbGet: vi.fn(), idbSet: vi.fn(), idbSaveLater: vi.fn()}))

/** dialog.open 先回缓存，最新一页在后台取：等到 synced 再断言，不按固定时长等 */
const waitSynced = () => vi.waitFor(() => expect(updates()).toContainEqual(expect.objectContaining({synced: true})))

function call(method: string, params: Record<string, unknown> = {}) {
    return shell.handlers[method]!(params)
}

function updates(session = 's1') {
    return shell.events.filter(event => event.name === 'dialog.update' && event.data['session'] === session).map(event => event.data)
}

function text(id: number, extra: Partial<DialogMessage> = {}): DialogMessage {
    return {id, dialog_id: 7, userid: 2, type: 'text', msg: {text: `<p>m${id}</p>`}, created_at: '2026-11-17 10:00:00', ...extra}
}

/** 接口按路径返回 */
function route(map: Record<string, unknown>) {
    vi.mocked(get).mockImplementation(async (path: string) => {
        if (!(path in map)) {
            throw new Error(`unexpected ${path}`)
        }
        const data = map[path]
        return {data: typeof data === 'function' ? (data as () => unknown)() : data, msg: ''}
    })
}

beforeEach(() => {
    setActivePinia(createPinia())
    shell.events = []
    useUserStore().info = {...useUserStore().info, userid: 1, token: 't'}
    useDialogStore().save({id: 7, type: 'group', name: 'G', people: 3})
    setupSharedWebViewDialog()
})

afterEach(async () => {
    await call('dialog.close', {session: 's1'})
    vi.clearAllMocks()
})

describe('dialog.open', () => {
    it('先回缓存，取回最新一页后推送新消息与 synced', async () => {
        useMessageStore().save([text(1, {next_id: 2})])
        route({
            'dialog/open/event': {},
            'dialog/msg/list': {list: [text(2, {prev_id: 1})]},
        })
        const page = await call('dialog.open', {session: 's1', dialogId: 7}) as {msgs: {id: number, text: string}[], dialog: {name: string}}
        expect(page.msgs.map(msg => [msg.id, msg.text])).toEqual([[1, 'm1']])
        expect(page.dialog.name).toBe('G')
        await waitSynced()
        const pushed = updates()
        expect(pushed.flatMap(update => (update['upsert'] as {id: number}[] | undefined ?? []).map(msg => msg.id))).toContain(2)
        expect(pushed.at(-1)).toMatchObject({synced: true})
    })

    it('不能发言的提示与网页一致：员工只读 > 禁言 > 账号停用，变化时跟着推送', async () => {
        const readonly = '继续对话请找 AI 助手'
        useDialogStore().save({id: 7, ai_readonly: readonly, dialog_mute: 'close', is_disable: true})
        route({'dialog/open/event': {}, 'dialog/msg/list': {list: []}})
        const page = await call('dialog.open', {session: 's1', dialogId: 7}) as {dialog: {inputBlock: string}}
        expect(page.dialog.inputBlock).toBe(readonly)
        await waitSynced()
        for (const [patch, inputBlock] of [
            [{ai_readonly: ''}, '禁言发言'],
            [{dialog_mute: 'open'}, '此账号已停用'],
            [{is_disable: false}, ''],
        ] as const) {
            shell.events = []
            useDialogStore().save({id: 7, ...patch})
            await nextTick()
            expect(updates()).toContainEqual(expect.objectContaining({dialog: expect.objectContaining({inputBlock})}))
        }
    })

    it('只推送变化的消息，删除的进 remove', async () => {
        useMessageStore().save([text(1), text(2)])
        route({'dialog/open/event': {}, 'dialog/msg/list': {list: []}})
        await call('dialog.open', {session: 's1', dialogId: 7})
        await waitSynced()
        shell.events = []
        useMessageStore().save(text(2, {msg: {text: '<p>改了</p>'}, modify: 1}))
        await nextTick()
        expect(updates()).toEqual([expect.objectContaining({upsert: [expect.objectContaining({id: 2, text: '改了', modified: true})]})])
        shell.events = []
        useMessageStore().forget([1])
        await nextTick()
        expect(updates()).toEqual([expect.objectContaining({remove: [1]})])
    })

    it('线程：根消息排最前，回复不带引用；还有更早的时根消息不出现', async () => {
        useMessageStore().save([text(10)])
        route({'dialog/msg/list': {list: [text(13, {reply_id: 10, prev_id: 12}), text(12, {reply_id: 10, prev_id: 11})]}})
        await call('dialog.open', {session: 's1', dialogId: 7, thread: 10})
        await waitSynced()
        const first = updates().find(update => update['upsert']) as {upsert: {id: number, prevId: number, reply?: unknown}[]}
        // 列表最后一条带着更早一页的锚点 11，根消息要翻到头才出现
        expect(first.upsert.map(msg => [msg.id, msg.prevId])).toEqual([[12, 11], [13, 0]])
        expect(first.upsert[0]!.reply).toBeNull()
        // 存入缓存时去掉相对线程的 prev_id
        expect(useMessageStore().find(12)?.prev_id).toBeUndefined()

        route({'dialog/msg/list': {list: [text(11, {reply_id: 10, prev_id: 0})]}})
        await call('dialog.loadEarlier', {session: 's1', prevId: 11})
        const last = updates().at(-1) as {upsert: {id: number}[]}
        expect(last.upsert.map(msg => msg.id)).toEqual(expect.arrayContaining([10, 11]))
    })

    it('跨历史分段定位时切到目标分段并同步替换推送列表', async () => {
        useDialogStore().save({id: 7, type: 'user', name: 'AI 助手', session_id: 20})
        route({
            'dialog/open/event': {},
            'dialog/msg/list': {list: [text(201, {session_id: 20})], time: 1000, dialog: {id: 7, session_id: 20}},
        })
        await call('dialog.open', {session: 's1', dialogId: 7})
        await waitSynced()

        shell.events = []
        route({
            'dialog/msg/list': {list: [text(101, {session_id: 10})], time: 2000, session_id: 10},
        })
        const found = await call('dialog.loadAround', {session: 's1', id: 101})
        expect(found).toBe(true)
        expect(useDialogStore().find(7)?.session_id).toBe(10)
        expect(updates()).toContainEqual(expect.objectContaining({
            remove: [201],
            upsert: [expect.objectContaining({id: 101})],
        }))
    })
})

describe('msg.sendText', () => {
    beforeEach(async () => {
        route({'dialog/open/event': {}, 'dialog/msg/list': {list: []}})
        await call('dialog.open', {session: 's1', dialogId: 7})
        await waitSynced()
    })

    it('发出后随回应返回增量', async () => {
        vi.mocked(post).mockResolvedValue({data: text(20, {userid: 1}), msg: ''})
        const result = await call('msg.sendText', {session: 's1', text: '你好'}) as {id: number, update: {upsert: {id: number}[]}}
        expect(result.id).toBe(20)
        expect(result.update.upsert.map(msg => msg.id)).toEqual([20])
    })

    it('新发的文本网络不通报 offline，编辑照常报错', async () => {
        vi.mocked(post).mockRejectedValue(new ApiError(API_NETWORK_ERROR, '网络异常', null))
        await expect(call('msg.sendText', {session: 's1', text: '你好'})).rejects.toThrow('offline')
        await expect(call('msg.sendText', {session: 's1', text: '你好', updateId: 3})).rejects.toThrow('网络异常')
    })
})

describe('finishGroups', () => {
    it('分组之间去重，去掉不匹配的条目和空分组；纯数字按 id 匹配', () => {
        const groups = [
            {label: 'A', items: [{id: 1, name: '设计稿'}, {id: 2, name: '接口'}]},
            {label: 'B', items: [{id: 1, name: '设计稿'}, {id: 3, name: '设计评审'}]},
            {label: 'C', items: [{id: 4, name: '其他'}]},
        ]
        expect(finishGroups(groups, '设计')).toEqual([
            {label: 'A', items: [{id: 1, name: '设计稿'}]},
            {label: 'B', items: [{id: 3, name: '设计评审'}]},
        ])
        expect(finishGroups(groups, '4')).toEqual([{label: 'C', items: [{id: 4, name: '其他'}]}])
    })
})
