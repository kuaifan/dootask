/* eslint-disable local/no-hardcoded-color -- 测的就是日志里的色值 */
import {describe, expect, it} from 'vitest'
import {groupLogs, logChanges, logResetFlow, type ProjectLog} from './logs'

const log = (id: number, userid: number, ymd: string): ProjectLog => ({
    id, userid, detail: '修改', ymd, time: {ymd, week: '周一', segment: '上午', hi: '09:00'},
})

describe('groupLogs', () => {
    it('同一天同一个人合并，翻页追加', () => {
        const first = groupLogs([], [log(1, 1, '11-16'), log(2, 2, '11-16'), log(3, 1, '11-16')])
        expect(first).toHaveLength(1)
        expect(first[0]!.users.map(user => user.logs.map(item => item.id))).toEqual([[1, 3], [2]])
        const next = groupLogs(first, [log(4, 2, '11-16'), log(5, 1, '11-15')])
        expect(next.map(day => day.ymd)).toEqual(['11-16', '11-15'])
        expect(next[0]!.users[1]!.logs.map(item => item.id)).toEqual([2, 4])
        expect(first[0]!.users[1]!.logs).toHaveLength(1)
    })
})

describe('logChanges', () => {
    it('标签、链接、人员优先', () => {
        expect(logChanges({tags: [{name: 'a'}]})).toEqual([{type: 'tags', data: [{name: 'a'}]}])
        expect(logChanges({userid: 3})).toEqual([{type: 'user', data: [3]}])
    })
    it('改前改后的值', () => {
        expect(logChanges({change: ['旧', null]})).toEqual([{type: 'value', data: '旧'}, {type: 'value', data: ''}])
        expect(logChanges({change: {type: 'userid', data: [1, 2]}})).toEqual([{type: 'user', data: [1, 2]}])
    })
    it('没有记录', () => {
        expect(logChanges(null)).toEqual([])
        expect(logChanges([])).toEqual([])
    })
})

describe('logResetFlow', () => {
    it('取状态名', () => {
        expect(logResetFlow({flow: {flow_item_name: 'start|待处理|#fff'}})).toBe('待处理')
        expect(logResetFlow({flow: {flow_item_name: 'end|已完成'}})).toBe('已完成')
        expect(logResetFlow({})).toBe('')
    })
})
