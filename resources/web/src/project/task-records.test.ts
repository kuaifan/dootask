/* eslint-disable local/no-hardcoded-color -- 测的就是自定义色值 */
import {beforeEach, describe, expect, it, vi} from 'vitest'
import {get} from '@/api/client'
import type {ProjectFlow} from './flow-filter'
import {emptyRecordKeys, hasRecordKeys, loadTaskRecords, recordStatusText, recordTagText, statusGroups, type TaskRecord} from './task-records'

vi.mock('@/api/client', () => ({get: vi.fn()}))

function record(patch: Partial<TaskRecord> = {}): TaskRecord {
    return {id: 1, parent_id: 0, project_id: 1, column_id: 1, name: '任务', ...patch}
}

const flow = (id: number, name: string): ProjectFlow => ({id, name, project_flow_item: [
    {id: id * 10, name: '待处理', status: 'start'},
    {id: id * 10 + 1, name: '已完成', status: 'end', color: '#123456'},
]})

describe('statusGroups', () => {
    it('没有工作流时只有完成状态一组，标题为空', () => {
        const groups = statusGroups([])
        expect(groups).toHaveLength(1)
        expect(groups[0]!.label).toBe('')
        expect(groups[0]!.options.map(({value}) => value)).toEqual(['completed', 'uncompleted'])
    })

    it('一个工作流时按工作流在前，选项值带 flow- 前缀', () => {
        const [byFlow, byState] = statusGroups([flow(1, '默认')])
        expect(byFlow!.options.map(({value, label}) => [value, label])).toEqual([['flow-10', '待处理'], ['flow-11', '已完成']])
        expect(byFlow!.options[1]!.tone).toBe('#123456')
        expect(byState!.options).toHaveLength(2)
    })

    it('多个工作流时选中文字带工作流名', () => {
        const [byFlow] = statusGroups([flow(1, 'A'), flow(2, 'B')])
        expect(byFlow!.options.map(({label}) => label)).toEqual(['A - 待处理', 'A - 已完成', 'B - 待处理', 'B - 已完成'])
        expect(byFlow!.options[2]!.name).toBe('待处理')
    })
})

describe('展示文字', () => {
    it('任务状态取工作流状态名，没有时按是否完成', () => {
        expect(recordStatusText(record({flow_item_name: 'progress|进行中|'}))).toBe('进行中')
        expect(recordStatusText(record({flow_item_name: '测试中'}))).toBe('测试中')
        expect(recordStatusText(record({complete_at: '2026-01-01'}))).toBe('已完成')
        expect(recordStatusText(record())).toBe('未完成')
    })

    it('标签用顿号连接，没有时为 -', () => {
        expect(recordTagText(record({task_tag: [{name: 'A'}, {name: 'B'}]}))).toBe('A、B')
        expect(recordTagText(record())).toBe('-')
    })

    it('有任一筛选值即为筛选中', () => {
        expect(hasRecordKeys(emptyRecordKeys())).toBe(false)
        expect(hasRecordKeys({...emptyRecordKeys(), tag: 'A'})).toBe(true)
    })
})

describe('loadTaskRecords', () => {
    beforeEach(() => {
        vi.mocked(get).mockResolvedValue({msg: '', data: {current_page: 1, total: 0, data: []}})
    })

    it('已归档按归档时间倒序', async () => {
        await loadTaskRecords('archived', 3, emptyRecordKeys(), 2, 20)
        expect(get).toHaveBeenLastCalledWith('project/task/lists', expect.objectContaining({project_id: 3, parent_id: -1, archived: 'yes', sorts: {archived_at: 'desc'}, page: 2, pagesize: 20}))
    })

    it('已删除按删除时间倒序', async () => {
        await loadTaskRecords('deleted', 3, emptyRecordKeys(), 1, 20)
        expect(get).toHaveBeenLastCalledWith('project/task/lists', expect.objectContaining({deleted: 'yes', sorts: {deleted_at: 'desc'}}))
    })
})
