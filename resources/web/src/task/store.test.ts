import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import {get} from '@/api/client'
import {useDialogStore} from '@/dialog/store'
import {useColumnStore} from '@/project/columns'
import {useProjectStore} from '@/project/store'
import {useBadgeStore} from '@/shell/badges'
import {useUserStore} from '@/user/store'
import {useTaskStore} from './store'
import type {Task} from './types'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
    post: vi.fn(),
}))

vi.mock('@/storage/idb', () => ({
    idbGet: vi.fn(async () => undefined),
    idbSet: vi.fn(async () => {}),
    idbSaveLater: vi.fn(),
    idbWhenSaved: vi.fn(async () => {}),
}))

const t = (id: number, extra: Partial<Task> = {}): Task => ({id, parent_id: 0, project_id: 1, column_id: 1, name: `任务${id}`, ...extra})
const mockedGet = vi.mocked(get)

beforeEach(() => {
    setActivePinia(createPinia())
    const user = useUserStore()
    user.info = {...user.info, userid: 1, token: 't'}
    mockedGet.mockImplementation(async path => {
        if (path === 'project/one') {
            return {data: {id: 1, name: '项目'}, msg: ''}
        }
        return {data: {}, msg: ''}
    })
})

afterEach(() => {
    vi.clearAllMocks()
})

describe('任务数据', () => {
    it('save：拆工作流名称，归档状态带给子任务', () => {
        const tasks = useTaskStore()
        tasks.save([t(1), t(2, {parent_id: 1})])
        tasks.save({id: 1, flow_item_name: 'end|已完成|gray', archived_at: '2026-11-16 10:00:00', archived_userid: 3})
        expect(tasks.find(1)).toMatchObject({flow_item_status: 'end', flow_item_name: '已完成', flow_item_color: 'gray'})
        expect(tasks.find(2)).toMatchObject({archived_at: '2026-11-16 10:00:00', archived_userid: 3})
    })

    it('save：按刷新标记补拉项目，本地没有主任务时补拉主任务', () => {
        const tasks = useTaskStore()
        tasks.save({...t(2, {parent_id: 1}), update_marking: {is_update_project: true}})
        expect(tasks.find(2)).not.toHaveProperty('update_marking')
        const paths = mockedGet.mock.calls.map(([path]) => path)
        expect(paths).toContain('project/task/one')
        expect(paths).toContain('project/one')
    })

    it('save：同步任务群聊的名称和群信息里已有的字段', () => {
        const dialogs = useDialogStore()
        dialogs.save({id: 9, type: 'group', group_type: 'task', name: '旧', group_info: {id: 1, complete_at: null}})
        useTaskStore().save({id: 1, name: '新', complete_at: '2026-11-16 10:00:00', end_at: '2026-11-20 00:00:00'})
        expect(dialogs.find(9)).toMatchObject({name: '新', group_info: {id: 1, complete_at: '2026-11-16 10:00:00'}})
        expect(dialogs.find(9)?.group_info).not.toHaveProperty('end_at')
    })

    it('forget：连子任务一起删，正在查看的保留', () => {
        const tasks = useTaskStore()
        tasks.save([t(1), t(2, {parent_id: 1}), t(3)])
        tasks.viewing = 3
        tasks.forget([1, 3])
        expect(tasks.tasks.map(({id}) => id)).toEqual([3])
    })

    it('protect：增量同步跳过原生详情页订阅中的任务，真正删除仍移除', () => {
        const tasks = useTaskStore()
        tasks.save([t(1, {archived_at: '2026-12-01 10:00:00'}), t(2)])
        const release = tasks.protect(1)
        tasks.forget([1, 2], {fromSync: true})
        expect(tasks.tasks.map(({id}) => id)).toEqual([1])
        tasks.forget([1])
        expect(tasks.tasks).toEqual([])
        release()
    })

    it('删除列表时删掉列表里的任务，删除项目时删掉项目的任务和列表', () => {
        const tasks = useTaskStore()
        const columns = useColumnStore()
        const projects = useProjectStore()
        projects.save({id: 1, name: 'A', project_column: [{id: 1, project_id: 1, name: '列1'}, {id: 2, project_id: 1, name: '列2'}]})
        tasks.save([t(1, {column_id: 1}), t(2, {column_id: 2})])
        expect(columns.ofProject(1)).toHaveLength(2)
        expect(projects.find(1)).not.toHaveProperty('project_column')
        columns.forget([1])
        expect(tasks.tasks.map(({id}) => id)).toEqual([2])
        projects.forget([1])
        expect(tasks.tasks).toEqual([])
        expect(columns.columns).toEqual([])
    })

    it('任务群聊的新消息让任务消息数加一', () => {
        const tasks = useTaskStore()
        tasks.save(t(1, {dialog_id: 5, msg_num: 2}))
        tasks.increaseMsgNum(5)
        expect(tasks.find(1)?.msg_num).toBe(3)
    })

    it('仪表盘角标跟着任务数据变', () => {
        const tasks = useTaskStore()
        const badges = useBadgeStore()
        tasks.save(t(1, {owner: 1, end_at: '2000-01-01 00:00:00'}))
        expect(badges.dashboard.overdue).toBe(0)
        return Promise.resolve().then(() => {
            expect(badges.dashboard.overdue).toBe(1)
        })
    })
})
