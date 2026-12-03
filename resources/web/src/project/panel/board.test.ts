import {describe, expect, it} from 'vitest'
import type {Task} from '@/task/types'
import {columnSortPatches, compareColumnTasks, sameOrder, sortColumns, taskSortPatches} from './board'

function task(fields: Partial<Task> & {id: number}): Task {
    return {parent_id: 0, project_id: 1, column_id: 1, name: `任务${fields.id}`, ...fields}
}

describe('board', () => {
    it('列表按 sort、id 排', () => {
        const columns = [{id: 3, project_id: 1, name: 'c', sort: 1}, {id: 2, project_id: 1, name: 'b', sort: 0}, {id: 1, project_id: 1, name: 'a', sort: 1}]
        expect(sortColumns(columns).map(({id}) => id)).toEqual([2, 1, 3])
    })

    it('未完成按 sort、id 在前，已完成按完成时间在后', () => {
        const list = [
            task({id: 1, complete_at: '2026-11-12 10:00:00'}),
            task({id: 2, sort: 2}),
            task({id: 3, complete_at: '2026-11-10 10:00:00'}),
            task({id: 4, sort: 1}),
            task({id: 5, sort: 1}),
        ]
        expect(list.sort(compareColumnTasks).map(({id}) => id)).toEqual([4, 5, 2, 3, 1])
    })

    it('只排列表时按位置给 sort', () => {
        expect(columnSortPatches([{id: 5, task: []}, {id: 3, task: []}])).toEqual([{id: 5, sort: 0}, {id: 3, sort: 1}])
    })

    it('排任务时子任务跟着主任务的 sort 和列表', () => {
        const tasks = [task({id: 1}), task({id: 2}), task({id: 9, parent_id: 2})]
        expect(taskSortPatches([{id: 10, task: [2]}, {id: 11, task: [1]}], tasks)).toEqual([
            {id: 2, sort: 0, column_id: 10},
            {id: 9, sort: 0, column_id: 10},
            {id: 1, sort: 0, column_id: 11},
        ])
    })

    it('sameOrder', () => {
        expect(sameOrder([{id: 1, task: [1, 2]}], [{id: 1, task: [1, 2]}])).toBe(true)
        expect(sameOrder([{id: 1, task: [1, 2]}], [{id: 1, task: [2, 1]}])).toBe(false)
    })
})
