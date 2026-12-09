import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {ApiError, get, post} from '@/api/client'
import {useTaskStore} from '@/task/store'
import type {Task} from '@/task/types'
import {useUserStore} from '@/user/store'
import {openNativeTask} from './task-session'
import {setupSharedWebViewTask} from './task'

const shell = vi.hoisted(() => ({
    handlers: {} as Record<string, (params: Record<string, unknown>) => unknown>,
    events: [] as {name: string, data: Record<string, unknown>}[],
    native: true,
}))

vi.mock('./shell', () => ({
    registerShellHandlers: (map: typeof shell.handlers) => {
        Object.assign(shell.handlers, map)
        return () => undefined
    },
    registerShellPreload: () => () => undefined,
    shellEmit: (name: string, data: Record<string, unknown>) => shell.events.push({name, data}),
    shellOpenNative: vi.fn(() => shell.native),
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

const flush = () => new Promise(resolve => setTimeout(resolve, 20))

function call(method: string, params: Record<string, unknown> = {}) {
    return shell.handlers[method]!(params)
}

function task(id: number, extra: Partial<Task> = {}): Task {
    return {id, name: `T${id}`, project_id: 3, column_id: 5, parent_id: 0, task_user: [], ...extra} as Task
}

/** 接口按路径返回，没登记的路径失败（详情等后台加载的失败不影响） */
function route(map: Record<string, unknown>) {
    const reply = async (path: string) => {
        if (!(path in map)) {
            throw new Error(`unexpected ${path}`)
        }
        const data = map[path]
        if (data instanceof Error) {
            throw data
        }
        return {data: typeof data === 'function' ? (data as () => unknown)() : data, msg: 'ok'}
    }
    vi.mocked(get).mockImplementation(reply)
    vi.mocked(post).mockImplementation(reply)
}

beforeEach(() => {
    setActivePinia(createPinia())
    shell.events = []
    shell.native = true
    useUserStore().info = {...useUserStore().info, userid: 1, token: 't'}
    setupSharedWebViewTask()
})

afterEach(async () => {
    await call('task.unwatch', {session: 's1'})
    vi.clearAllMocks()
})

describe('task.watch', () => {
    it('子任务改订主任务：先回缓存，取回最新后推送变化', async () => {
        useTaskStore().save([task(10), task(11, {parent_id: 10})])
        route({'project/task/one': task(10, {name: 'New'})})
        const page = await call('task.watch', {session: 's1', id: 11}) as {taskId: number, focusId: number, task: {name: string}, receive: boolean}
        expect(page).toMatchObject({taskId: 10, focusId: 11, task: {name: 'T10'}, receive: false})
        await flush()
        const updates = shell.events.filter(event => event.name === 'task.update' && event.data['session'] === 's1')
        expect(updates.some(event => (event.data['task'] as {name?: string} | undefined)?.name === 'New')).toBe(true)
    })

    it('网页点了领取后打开：随后的 watch 带 receive；已开着同一任务时直接推 task.receive', async () => {
        useTaskStore().save([task(10)])
        route({'project/task/one': task(10)})
        expect(openNativeTask(10, true)).toBe(true)
        const page = await call('task.watch', {session: 's1', id: 10}) as {receive: boolean}
        expect(page.receive).toBe(true)
        openNativeTask(10, true)
        expect(shell.events).toContainEqual({name: 'task.receive', data: {session: 's1'}})
    })

    it('没有原生页时返回 false，交给网页弹窗', () => {
        shell.native = false
        expect(openNativeTask(10)).toBe(false)
    })
})

describe('task ops', () => {
    it('改计划时间要确认时先返回提示，confirmed 后才提交', async () => {
        useTaskStore().save([task(10)])
        route({'project/task/update': task(10), 'users/task/browse_save': {}})
        const first = await call('task.setTimes', {id: 10, start: 0, end: 0}) as {confirm?: {content: string}}
        expect(first.confirm?.content).toBeTruthy()
        expect(post).not.toHaveBeenCalledWith('project/task/update', expect.anything())
        await call('task.setTimes', {id: 10, start: 0, end: 0, confirmed: true})
        expect(post).toHaveBeenCalledWith('project/task/update', expect.objectContaining({task_id: 10, times: ['', '', '']}))
    })

    it('完成时服务器要求选结束状态：返回可选的状态', async () => {
        useTaskStore().save([task(10)])
        const items = [{id: 7, name: '已完成', color: 'green', status: 'end', turns: []}]
        route({'project/task/update': new ApiError(-4005, '请选择结束状态', {flow_items: items})})
        const result = await call('task.setStatus', {id: 10, complete: true})
        expect(result).toEqual({choose: [{id: 7, name: '已完成', color: 'green', status: 'end'}]})
    })

    it('已有负责人时不能领取', () => {
        useTaskStore().save([task(10, {task_user: [{id: 1, userid: 2, owner: 1}]} as Partial<Task>)])
        expect(() => call('task.receive', {id: 10, start: 1, end: 2})).toThrow()
    })

    it('改名没变化时不提交', async () => {
        useTaskStore().save([task(10)])
        expect(await call('task.update', {id: 10, name: 'T10'})).toEqual({msg: ''})
        expect(post).not.toHaveBeenCalled()
    })
})

describe('taskAdd', () => {
    it('登录失效（token 为空）时 init 直接拒绝，不拿旧缓存打开新建页', async () => {
        useUserStore().expire()
        await expect(call('taskAdd.init')).rejects.toThrow('请登录后继续...')
    })

    it('已登录时 places、members 与 submit 正常走接口', async () => {
        route({
            'project/lists': {data: [{id: 3, name: 'P3', project_column: [{id: 5, name: 'C5'}]}], last_page: 1},
            'users/search': {data: [{userid: 1, nickname: 'U1'}], current_page: 1, last_page: 1},
            'system/priority': [],
            'project/task/add': {...task(99), is_visible: 1},
        })
        const places = await call('taskAdd.places') as {projects: {id: number, columns: {id: number}[]}[]}
        expect(places.projects).toEqual([{id: 3, name: 'P3', columns: [{id: 5, name: 'C5'}]}])
        const members = await call('task.members', {projectId: 3}) as {userid: number}[]
        expect(members.map(item => item.userid)).toEqual([1])
        const added = await call('taskAdd.submit', {projectId: 3, columnId: 5, name: '新任务', owners: [1]})
        expect(added).toEqual({msg: 'ok', id: 99})
    })

    it('支持自定义字段拉取默认值、提交、详情编辑与跨项目移动预检', async () => {
        const fieldDef = {
            id: 21, project_id: 3, scope: 'project', name: '客户名称', type: 'text',
            config: {}, default_value: '默认客户', is_required: true, show_in_card: true, show_in_table: true,
            sort: 1, userid: 1, enabled: true, readonly: false,
        }
        useTaskStore().save([task(10, {custom_fields: {21: '星辰科技'}})])
        route({
            'project/field/list': {lists: [fieldDef]},
            'project/field/value': {task_id: 10, custom_fields: {21: '新客户'}},
            'project/field/move_preview': {
                kept: [],
                dropped: [{field_id: 21, name: '客户名称', type: 'text', scope: 'project', value: '新客户', display: '新客户'}],
                added: [{field_id: 30, field: {...fieldDef, id: 30, project_id: 4, name: '验收说明', default_value: null}, default_value: null, default_display: '', has_default: false, is_required: true, needs_input: true}],
            },
            'project/task/add': {...task(100), is_visible: 1},
            'project/task/move': task(10, {project_id: 4, column_id: 8}),
            'system/priority': [],
            'users/task/browse_save': {},
        })

        const fieldsRes = await call('taskAdd.fields', {projectId: 3}) as {list: {id: number, value: unknown}[]}
        expect(fieldsRes.list).toEqual([expect.objectContaining({id: 21, value: '默认客户', required: true})])

        await call('taskAdd.submit', {projectId: 3, columnId: 5, name: '带字段', customFields: {21: '星辰科技'}})
        expect(post).toHaveBeenCalledWith('project/task/add', expect.objectContaining({custom_fields: {21: '星辰科技'}}), expect.anything())

        await call('task.setCustomFields', {id: 10, values: {21: '新客户'}})
        expect(post).toHaveBeenCalledWith('project/field/value', {task_id: 10, values: {21: '新客户'}})
        expect(useTaskStore().find(10)?.custom_fields).toEqual({21: '新客户'})

        const preview = await call('task.movePreview', {id: 10, projectId: 4}) as {dropped: {fieldId: number}[], added: {fieldId: number, needsInput: boolean}[]}
        expect(preview.dropped).toEqual([expect.objectContaining({fieldId: 21})])
        expect(preview.added).toEqual([expect.objectContaining({fieldId: 30, needsInput: true})])

        await call('task.move', {id: 10, copy: false, projectId: 4, columnId: 8, flowItemId: 0, owners: [], assists: [], customFields: {30: '已签收'}})
        expect(post).toHaveBeenCalledWith('project/task/move', expect.objectContaining({custom_fields: {30: '已签收'}}))
    })
})
