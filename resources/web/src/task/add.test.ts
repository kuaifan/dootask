import {describe, expect, it, vi} from 'vitest'
import type {TaskTemplate} from '@/project/templates'

vi.mock('@/storage/idb', () => ({idbGet: vi.fn(), idbSet: vi.fn()}))

const {nativeTaskAddPreset, templateChips} = await import('./add')
const {dayjs} = await import('@/utils/dayjs')

function template(id: number, projectId: number, fields: Partial<TaskTemplate> = {}): TaskTemplate {
    return {id, project_id: projectId, name: `模板${id}`, is_default: 0, ...fields}
}

describe('templateChips', () => {
    it('本项目有模板时显示本项目的全部（按排序），有别的项目的模板时显示更多', () => {
        const templates = [template(1, 1, {sort: 2}), template(2, 1, {sort: 1}), template(3, 2)]
        expect(templateChips(templates, 1, true)).toEqual({list: [templates[1], templates[0]], more: true})
        expect(templateChips(templates.slice(0, 2), 1, true).more).toBe(false)
    })

    it('本项目没有模板时借用别的项目最常用的 3 个', () => {
        const templates = [1, 5, 3, 4].map((count, index) => template(index + 1, 2, {use_count: count}))
        const {list, more} = templateChips(templates, 1, true)
        expect(list.map(item => item.id)).toEqual([2, 4, 3])
        expect(more).toBe(true)
    })

    it('关闭共享时只用本项目的', () => {
        expect(templateChips([template(1, 2)], 1, false)).toEqual({list: [], more: false})
    })
})

describe('nativeTaskAddPreset', () => {
    it('时间换成毫秒、开始结束都有才带，选了优先级才带', () => {
        const times = ['2026-11-17 09:00', '2026-11-17 18:00']
        expect(JSON.parse(nativeTaskAddPreset({project_id: 3, column_id: 0, name: '写周报', times, p_level: 2, p_name: '重要'}))).toEqual({
            name: '写周报',
            projectId: 3,
            start: dayjs(times[0]).valueOf(),
            end: dayjs(times[1]).valueOf(),
            priority: 2,
        })
        expect(JSON.parse(nativeTaskAddPreset({times: ['2026-11-17 09:00', ''], p_level: 1}))).toEqual({})
    })
})
