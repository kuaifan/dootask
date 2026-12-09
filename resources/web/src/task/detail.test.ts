import {beforeEach, describe, expect, it, vi} from 'vitest'
import {createPinia, setActivePinia} from 'pinia'
import type {RelatedTask} from './related'

const fetchRelatedTasks = vi.fn<(taskId: number) => Promise<RelatedTask[]>>()

vi.mock('./related', () => ({
    fetchRelatedTasks: (taskId: number) => fetchRelatedTasks(taskId),
}))

import {useTaskDetailStore} from './detail'

function sampleRelated(id: number, name: string): RelatedTask {
    return {
        related_task_id: id,
        mention: true,
        task: {name, project_id: 1, flow_item_id: 0, flow_item_name: '', flow_item_status: '', flow_item_color: '', complete_at: null, archived_at: null},
    }
}

describe('useTaskDetailStore 缓存（关联任务与 AI 员工）', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        fetchRelatedTasks.mockReset()
    })

    it('按任务 ID 缓存关联任务，静默刷新期间保留旧缓存不置空', async () => {
        const store = useTaskDetailStore()
        const first = [sampleRelated(101, '关联一')]
        fetchRelatedTasks.mockResolvedValueOnce(first)
        await store.loadRelated(10)
        expect(store.relatedTasks(10)).toEqual(first)

        // 第二次刷新在接口返回前，旧缓存依然可用；返回后静默替换
        let resolveSecond!: (list: RelatedTask[]) => void
        fetchRelatedTasks.mockImplementationOnce(() => new Promise(resolve => {
            resolveSecond = resolve
        }))
        const pending = store.loadRelated(10)
        expect(store.relatedTasks(10)).toEqual(first)

        const second = [sampleRelated(101, '关联一'), sampleRelated(102, '关联二')]
        resolveSecond(second)
        await pending
        expect(store.relatedTasks(10)).toEqual(second)
        expect(store.relatedTasks(999)).toEqual([])
    })

    it('按任务 ID 缓存 AI 员工指派与可选项，不同任务互不干扰', () => {
        const store = useTaskDetailStore()
        expect(store.employee(10)).toBeUndefined()

        store.saveEmployee(10, {
            assignment: null,
            options: [{userid: 7, name: '小助', avatar: '', intro: ''}],
        })
        store.saveEmployee(11, {
            assignment: null,
            options: [],
        })

        expect(store.employee(10)?.options).toHaveLength(1)
        expect(store.employee(11)?.options).toEqual([])
    })
})
