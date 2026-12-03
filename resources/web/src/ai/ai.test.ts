import {describe, expect, it} from 'vitest'
import {parseProjectOutput, renderProjectOutput} from '@/project/ai'
import {parseTaskOutput, renderTaskOutput} from '@/task/ai'
import type {AiChatMessage} from './agent'
import {groupTurns} from './agent'
import {parseJsonOutput, textList} from './assistant'
import {buildComposeSystem, normalizeContextEntries} from './compose'
import {modelNames, parseModelGroups, pickModelId} from './models'
import {partsEmpty, partsText, PartsBuilder} from './protocol'
import {postponedTimes, remindHtml} from './cards/followup'
import {selectPrompts} from './welcome-prompts'

function message(id: number, role: string): AiChatMessage {
    return {id, role, parts: []} as unknown as AiChatMessage
}

describe('PartsBuilder', () => {
    it('文字、思考、工具按事件累积', () => {
        const builder = new PartsBuilder()
        builder.apply({type: 'REASONING_START', messageId: 'r', timestamp: 1})
        builder.apply({type: 'REASONING_MESSAGE_CONTENT', messageId: 'r', delta: '想'})
        builder.apply({type: 'REASONING_END', messageId: 'r', timestamp: 2})
        builder.apply({type: 'TOOL_CALL_START', toolCallId: 't', toolCallName: 'search'})
        builder.apply({type: 'TOOL_CALL_ARGS', toolCallId: 't', delta: '{"q":1}'})
        builder.apply({type: 'TOOL_CALL_END', toolCallId: 't', metadata: {title: '搜索'}})
        builder.apply({type: 'TOOL_CALL_RESULT', toolCallId: 't', content: 'ok'})
        builder.apply({type: 'TEXT_MESSAGE_START', messageId: 'm'})
        builder.apply({type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: '你'})
        builder.apply({type: 'TEXT_MESSAGE_CONTENT', messageId: 'm', delta: '好'})
        const [reasoning, tool, text] = builder.parts
        expect(reasoning).toMatchObject({type: 'reasoning', text: '想', started_at: 1, ended_at: 2})
        expect(tool).toMatchObject({type: 'tool', title: '搜索', args: '{"q":1}', status: 'done', result: 'ok'})
        expect(text).toMatchObject({type: 'text', text: '你好'})
        expect(partsText(builder.parts)).toBe('你好')
    })

    it('中断生成确认项，恢复时写回结果；出错时进行中的工具标为失败', () => {
        const builder = new PartsBuilder()
        builder.apply({type: 'TOOL_CALL_START', toolCallId: 't', toolCallName: 'x'})
        builder.apply({type: 'RUN_ERROR'})
        expect(builder.parts[0]).toMatchObject({status: 'error'})
        builder.apply({
            type: 'RUN_FINISHED',
            outcome: {type: 'interrupt', interrupts: [{id: 'c', reason: 'confirmation', message: '删除？', expiresAt: '2026-01-01T00:00:00Z'}]},
        })
        expect(builder.parts[1]).toMatchObject({type: 'confirm', status: 'pending', summary: '删除？', expires_at: 1767225600})
        builder.apply({type: 'RUN_STARTED', input: {resume: [{interruptId: 'c', payload: {approved: true}}]}})
        expect(builder.parts[1]).toMatchObject({status: 'approved'})
    })

    it('partsEmpty：只有空白文字算空', () => {
        expect(partsEmpty([{type: 'text', id: '', text: '  '}])).toBe(true)
        expect(partsEmpty([{type: 'text', id: '', text: 'a'}])).toBe(false)
    })
})

describe('groupTurns', () => {
    it('问题 + 回复成组，孤立回复单独成组，最后一组标 isLast', () => {
        const turns = groupTurns([message(1, 'user'), message(2, 'assistant'), message(3, 'assistant'), message(4, 'user')])
        expect(turns.map(turn => turn.key)).toEqual(['u1', 'a3', 'u4'])
        expect(turns[0]!.assistant?.id).toBe(2)
        expect(turns.map(turn => turn.isLast)).toEqual([false, false, true])
    })
})

describe('compose', () => {
    it('normalizeContextEntries：去空条目，++++ 结尾与下一条同角色合并', () => {
        expect(normalizeContextEntries([['system', 'S'], ['human', ''], ['human', '背景++++'], ['human', '输入'], 'x'])).toEqual([
            ['system', 'S'],
            ['human', '背景\n输入'],
        ])
    })

    it('buildComposeSystem：去掉用户输入和 assistant 条目，其余并成补充设定', () => {
        const hook = (context: [string, string][]) => [['system', '提示'], ['assistant', '旧回复'], ['human', '背景++++'], ...context] as never
        expect(buildComposeSystem(hook, '输入')).toBe('提示\n\n背景')
        expect(buildComposeSystem(hook, '')).toBe('提示\n\n背景++++')
        expect(buildComposeSystem(undefined, '输入')).toBe('')
    })
})

describe('models', () => {
    it('modelNames：JSON（去掉隐藏）与旧格式', () => {
        expect(modelNames('[{"id":"a","name":"A"},{"id":"b","hidden":true},{"id":"c"}]')).toEqual([
            {value: 'a', label: 'A'},
            {value: 'c', label: 'c'},
        ])
        expect(modelNames('x|X\n\ny')).toEqual([{value: 'x', label: 'X'}, {value: 'y', label: 'y'}])
    })

    it('parseModelGroups 按服务商顺序；pickModelId 当前 > 缓存 > 默认 > 第一个', () => {
        const groups = parseModelGroups({
            custom_models: 'm1',
            claude_models: 'c1\nc2',
            claude_model: 'c2',
            openai_models: 'o1',
        })
        expect(groups.map(group => group.type)).toEqual(['openai', 'claude', 'custom'])
        expect(pickModelId(groups, 'custom:m1', 'openai:o1')).toBe('custom:m1')
        expect(pickModelId(groups, 'gone', 'openai:o1')).toBe('openai:o1')
        expect(pickModelId(groups)).toBe('claude:c2')
        expect(pickModelId(parseModelGroups({a_models: 'z'}))).toBe('a:z')
    })
})

describe('selectPrompts', () => {
    it('置顶优先，不重复，数量正确', () => {
        const prompts = [
            {id: 1, type: 'a', pin: true},
            {id: 2, type: 'a'},
            {id: 3, type: 'b'},
            {id: 4, type: 'c'},
            {id: 5, type: 'c'},
        ]
        for (let i = 0; i < 20; i++) {
            const selected = selectPrompts(prompts, 3)
            expect(selected).toHaveLength(3)
            expect(selected[0]!.id).toBe(1)
            expect(new Set(selected.map(item => item.type))).toEqual(new Set(['a', 'b', 'c']))
        }
    })
})

describe('JSON 输出解析', () => {
    it('parseJsonOutput：原文、代码块、截取花括号', () => {
        expect(parseJsonOutput('{"a":1}')).toEqual({a: 1})
        expect(parseJsonOutput('说明\n```json\n{"a":2}\n```')).toEqual({a: 2})
        expect(parseJsonOutput('结果：{"a":3} 完')).toEqual({a: 3})
        expect(parseJsonOutput('[1]')).toBeNull()
        expect(parseJsonOutput('无')).toBeNull()
    })

    it('textList：数组对象取名称，字符串按分隔符拆', () => {
        expect(textList([{name: 'A'}, ' B ', null])).toEqual(['A', 'B'])
        expect(textList('甲，乙;丙|丁')).toEqual(['甲', '乙', '丙', '丁'])
    })

    it('新建项目', () => {
        expect(parseProjectOutput('{"name":"官网","columns":["设计","开发"]}')).toEqual({name: '官网', columns: ['设计', '开发']})
        expect(renderProjectOutput('{"name":"官网","columns":["设计"]}')).toBe('## 官网\n\n1. 设计')
        expect(renderProjectOutput('随便说说')).toBe('随便说说')
    })

    it('新建任务：子任务去编号、去重、最多 8 个', () => {
        const output = parseTaskOutput(JSON.stringify({
            title: '登录',
            content: '说明',
            subtasks: ['1. 接口', '- 接口', {title: '页面'}, ...Array.from({length: 10}, (_, i) => `项${i}`)],
        }))
        expect(output?.title).toBe('登录')
        expect(output?.subtasks.slice(0, 2)).toEqual(['接口', '页面'])
        expect(output?.subtasks).toHaveLength(8)
        expect(renderTaskOutput('{"title":"T","content":"C","subtasks":"a\\nb"}')).toBe('## T\n\nC\n\n1. a\n2. b')
    })
})

describe('跟进卡', () => {
    it('延期一天只挪截止', () => {
        expect(postponedTimes({start_at: '2026-11-20 09:00:00', end_at: '2026-11-24 18:00:00'}))
            .toEqual(['2026-11-20 09:00:00', '2026-11-25 18:00:00'])
        expect(postponedTimes({start_at: '', end_at: '2026-11-30 18:00:00'}))
            .toEqual(['2026-11-30 18:00:00', '2026-12-01 18:00:00'])
        expect(postponedTimes({end_at: null})).toBeNull()
    })

    it('提醒文字里的 @负责人 转成提及，删掉的不提及', () => {
        const owners = [{userid: 3, nickname: '张三'}, {userid: 4, nickname: '李四'}]
        const html = remindHtml('@张三 进展怎么样？', owners)
        expect(html).toContain('data-id="3"')
        expect(html).not.toContain('data-id="4"')
        expect(html.endsWith('进展怎么样？</p>')).toBe(true)
    })
})
