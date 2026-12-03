import {describe, expect, it} from 'vitest'
import {parseTaskOutput, partialTaskOutput} from './ai'

describe('partialTaskOutput', () => {
    it('读出写到一半的标题和说明', () => {
        expect(partialTaskOutput('{"title": "整理需求", "content": "## 背景\\n用户反')).toEqual({
            title: '整理需求',
            description: '## 背景\n用户反',
            subtasks: [],
        })
    })

    it('末尾写到一半的转义不出错', () => {
        expect(partialTaskOutput('{"title": "A\\').title).toBe('A')
        expect(partialTaskOutput('{"title": "A\\u4e').title).toBe('A')
        expect(partialTaskOutput('{"title": "A\\u4e2d"').title).toBe('A中')
    })

    it('子任务只取写完的', () => {
        const raw = '```json\n{"title": "T", "content": "C", "subtasks": ["1. 调研", "设计", "开'
        expect(partialTaskOutput(raw).subtasks).toEqual(['调研', '设计'])
    })

    it('子任务数组结束后不再往后读', () => {
        expect(partialTaskOutput('{"subtasks": ["甲"], "note": "乙"}').subtasks).toEqual(['甲'])
    })

    it('还没有字段时为空', () => {
        expect(partialTaskOutput('{')).toEqual({title: '', description: '', subtasks: []})
    })

    it('写完后与完整解析一致', () => {
        const raw = '{"title": "T", "content": "C", "subtasks": ["a", "b"]}'
        expect(partialTaskOutput(raw)).toEqual(parseTaskOutput(raw))
    })
})
