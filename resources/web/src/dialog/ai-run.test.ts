import {describe, expect, it} from 'vitest'
import type {AiPart} from '@/ai/protocol'
import {parseAiSuggestion} from '@/task/ai-suggestion'
import {aiModelGroups, aiModelLabel, splitAiModel} from './ai-bot'
import {isAiRendered, lastAiTurn, markdownSegments, questionText} from './ai-run'
import {batchSize} from './stream'
import type {DialogMessage} from './types'

function message(msg: Record<string, unknown>): DialogMessage {
    return {id: 1, dialog_id: 1, userid: 2, type: 'text', msg} as DialogMessage
}

describe('lastAiTurn', () => {
    const ask = {id: 1, dialog_id: 1, userid: 9, type: 'text', created_at: 't', msg: {text: '<p>问</p>'}} as DialogMessage
    const reply = (ai: Record<string, unknown>) => ({id: 2, dialog_id: 1, userid: 5, type: 'text', created_at: 't', msg: {text: '答', ai}}) as DialogMessage

    it('最后一条是我发起、已结束的回复时才算', () => {
        expect(lastAiTurn([ask, reply({status: 'done', initiator: 9, ask: 1})], 9)).toEqual({ask, reply: reply({status: 'done', initiator: 9, ask: 1})})
        expect(lastAiTurn([ask, reply({status: 'running', initiator: 9, ask: 1})], 9)).toBeNull()
        expect(lastAiTurn([ask, reply({status: 'done', initiator: 3, ask: 1})], 9)).toBeNull()
        expect(lastAiTurn([reply({status: 'done', initiator: 9, ask: 1}), {...ask, id: 3}], 9)).toBeNull()
    })

    it('到点主动发的消息不算', () => {
        expect(lastAiTurn([ask, reply({status: 'done', initiator: 9, proactive: {key: 'morning_brief', trigger_id: 0, run_id: 4}})], 9)).toBeNull()
    })

    it('发送中的消息不算，问题没加载时只有回复', () => {
        const sending = {id: 0, dialog_id: 1, userid: 9, type: 'text', msg: {text: 'x'}} as DialogMessage
        expect(lastAiTurn([reply({status: 'error', initiator: 9, ask: 1}), sending], 9)?.ask).toBeNull()
    })

    it('问题文字去掉图片、按段换行', () => {
        expect(questionText(message({text: '<p>第一行</p><p>[:IMAGE:browse:10:10:a.png::]</p><p>a &amp; b</p>'}))).toBe('第一行\na & b')
    })
})

describe('isAiRendered', () => {
    it('进行中、占位正文、保存了正文片段时按片段显示', () => {
        expect(isAiRendered(message({text: 'hi'}))).toBe(false)
        expect(isAiRendered(message({text: 'hi', ai: {status: 'running'}}))).toBe(true)
        expect(isAiRendered(message({text: '...', ai: {status: 'cancelled'}}))).toBe(true)
        expect(isAiRendered(message({text: 'hi', ai: {status: 'done', parts: [{type: 'text', id: 'a', text: 'hi'}]}}))).toBe(true)
        expect(isAiRendered(message({text: 'hi', ai: {status: 'done', parts: [{type: 'card', id: 'c'}]}}))).toBe(false)
    })
})

describe('markdownSegments', () => {
    it('卡片按 fallback 原位替换，找不到的放末尾', () => {
        const parts: AiPart[] = [
            {type: 'card', id: 'a', fallback: '- 任务一'},
            {type: 'text', id: 't', text: ''},
            {type: 'card', id: 'b', fallback: '不存在'},
        ]
        const segments = markdownSegments('开头\n- 任务一\n结尾', parts)
        expect(segments.map(segment => segment.type === 'card' ? `card:${segment.part.id}` : segment.text)).toEqual(['开头', 'card:a', '结尾', 'card:b'])
    })

    it('没有卡片时原文一段，空文本不出段', () => {
        expect(markdownSegments('正文')).toEqual([{type: 'text', text: '正文'}])
        expect(markdownSegments('  ')).toEqual([])
    })
})

describe('parseAiSuggestion', () => {
    it('解析采纳 / 忽略链接，userid 只给负责人、related 只给相似任务', () => {
        expect(parseAiSuggestion('dootask://ai-apply/assignee/3/9?userid=5&related=7')).toEqual({action: 'apply', type: 'assignee', task_id: 3, msg_id: 9, userid: 5})
        expect(parseAiSuggestion('dootask://ai-dismiss/similar/3/9?related=7')).toEqual({action: 'dismiss', type: 'similar', task_id: 3, msg_id: 9, related: 7})
        expect(parseAiSuggestion('dootask://ai-apply/description/3/9')).toEqual({action: 'apply', type: 'description', task_id: 3, msg_id: 9})
        expect(parseAiSuggestion('dootask://task/3')).toBeNull()
    })
})

describe('AI 员工模型', () => {
    const config = {
        model: 'openai/gpt',
        models: [
            {label: 'GPT', value: 'openai/gpt', group: 'ChatGPT'},
            {label: 'Claude', value: 'claude/c', group: 'Claude'},
            {label: 'GPT mini', value: 'openai/mini', group: 'ChatGPT'},
        ],
    }

    it('显示当前模型的名称，不认识的显示原值，没有时用原文字', () => {
        expect(aiModelLabel('选择模型', config)).toBe('GPT')
        expect(aiModelLabel('选择模型', {...config, model: 'xai/grok'})).toBe('xai/grok')
        expect(aiModelLabel('选择模型')).toBe('选择模型')
    })

    it('弹窗里按来源分组（保持顺序），来源名作组标题，选项 id 是 来源/模型名', () => {
        expect(aiModelGroups(config)).toEqual([
            {type: 'ChatGPT', label: 'ChatGPT', defaultModel: '', options: [
                {id: 'openai/gpt', type: 'openai', value: 'gpt', label: 'GPT'},
                {id: 'openai/mini', type: 'openai', value: 'mini', label: 'GPT mini'},
            ]},
            {type: 'Claude', label: 'Claude', defaultModel: '', options: [
                {id: 'claude/c', type: 'claude', value: 'c', label: 'Claude'},
            ]},
        ])
    })

    it('按第一个斜杠拆出来源和模型名', () => {
        expect(splitAiModel('dooai/doo-pro')).toEqual({type: 'dooai', name: 'doo-pro'})
        expect(splitAiModel('ollama/library/qwen:7b')).toEqual({type: 'ollama', name: 'library/qwen:7b'})
        expect(splitAiModel('dooai/')).toEqual({type: 'dooai', name: ''})
    })
})

describe('流式正文', () => {
    it('排队越多一批越大', () => {
        expect([1, 5, 6, 20, 21, 50, 51].map(batchSize)).toEqual([1, 1, 2, 2, 5, 5, 10])
    })
})
