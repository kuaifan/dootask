import {describe, expect, it} from 'vitest'
import {filterProjects, sortProjects, writableProjects} from './list'
import type {Project} from './store'

const p = (id: number, extra: Partial<Project> = {}): Project => ({id, name: `项目${id}`, ...extra})

describe('sortProjects', () => {
    it('置顶在前，置顶时间新的在前', () => {
        const list = sortProjects([
            p(1),
            p(2, {top_at: '2026-01-01 10:00:00'}),
            p(3, {top_at: '2026-02-01 10:00:00'}),
        ])
        expect(list.map(item => item.id)).toEqual([3, 2, 1])
    })

    it('未置顶按自定义排序，没排序的在后，再按 ID 倒序', () => {
        const list = sortProjects([p(1), p(2, {sort: 1}), p(3, {sort: 0}), p(4)])
        expect(list.map(item => item.id)).toEqual([3, 2, 4, 1])
    })

    it('不改原数组', () => {
        const source = [p(1), p(2)]
        sortProjects(source)
        expect(source.map(item => item.id)).toEqual([1, 2])
    })
})

describe('filterProjects', () => {
    it('按名称、描述搜索，不区分大小写', () => {
        const list = [p(1, {name: 'Alpha'}), p(2, {desc: '含 alpha 描述'}), p(3)]
        expect(filterProjects(list, ' ALPHA ').map(item => item.id)).toEqual([1, 2])
    })

    it('空关键词返回全部', () => {
        expect(filterProjects([p(1), p(2)], '')).toHaveLength(2)
    })
})

describe('writableProjects', () => {
    it('排除已归档和负责人视角只读项目', () => {
        const list = [p(1), p(2, {archived_at: '2026-01-01 00:00:00'}), p(3, {department_readonly: true})]
        expect(writableProjects(list).map(item => item.id)).toEqual([1])
    })
})
