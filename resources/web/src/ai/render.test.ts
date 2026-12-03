import {describe, expect, it, vi} from 'vitest'
import {createInputHistory} from '@/storage/input-history'
import {dayjs} from '@/utils/dayjs'
import {buildBlocks, confirmTargets, formatElapsed, formatToolArgs, toolState, toolSummary} from './blocks'
import {repairMarkdownTail, splitTaskLists} from './markdown'
import type {AiPart, ConfirmPart, ToolPart} from './protocol'
import {formatReplyTime, formatSessionTime} from './time'

vi.mock('@/storage/idb', () => ({idbGet: vi.fn(() => Promise.resolve(['旧一', '旧二'])), idbSet: vi.fn(() => Promise.resolve())}))

function tool(id: string, extra: Partial<ToolPart> = {}): ToolPart {
    return {type: 'tool', id, name: 'search', title: '搜索', args: '', status: 'done', ...extra}
}

function confirm(id: string, status = 'pending', targets: unknown[] = []): ConfirmPart {
    return {type: 'confirm', id, status, summary: '', targets, expires_at: null}
}

describe('buildBlocks', () => {
    it('连续的思考与工具收进一个执行过程组，正文断开', () => {
        const parts: AiPart[] = [
            {type: 'reasoning', id: 'r', text: '第一行\n第二行', started_at: 1000, ended_at: 2000},
            tool('t1', {status: 'error'}),
            {type: 'text', id: 'm', text: '答复'},
            tool('t2'),
        ]
        const blocks = buildBlocks(parts)
        expect(blocks.map(block => block.type)).toEqual(['process', 'text', 'process'])
        expect(blocks[0]).toMatchObject({live: false, toolCount: 1, failedCount: 1, startedAt: 1000})
        expect(blocks[0]!.type === 'process' && blocks[0]!.items[0]).toMatchObject({kind: 'reasoning', summary: '第一行'})
    })

    it('生成中：最后的执行过程组进行中，思考摘要取最后一行', () => {
        const blocks = buildBlocks([{type: 'reasoning', id: 'r', text: '第一行\n第二行', started_at: 1000}], true)
        expect(blocks[0]).toMatchObject({type: 'process', live: true})
        expect(blocks[0]!.type === 'process' && blocks[0]!.items[0]).toMatchObject({live: true, summary: '第二行'})
    })

    it('带确认的工具单独成行，找不到工具的确认单独成块，隐藏工具不显示', () => {
        const parts: AiPart[] = [
            tool('t1', {status: 'running'}),
            confirm('t1'),
            tool('todo', {name: 'write_todos'}),
            confirm('lost'),
        ]
        const blocks = buildBlocks(parts, true)
        expect(blocks.map(block => block.type)).toEqual(['tool', 'confirm'])
        expect(blocks[0]!.type === 'tool' && blocks[0]!.item.confirm.id).toBe('t1')
    })

    it('计划统计完成数，空计划不显示', () => {
        const blocks = buildBlocks([
            {type: 'step', id: 's', items: [{content: 'a', status: 'completed'}, {content: 'b', status: 'pending'}, null]},
            {type: 'step', id: 'e', items: []},
        ])
        expect(blocks).toEqual([{type: 'step', key: 'step:s', items: [{content: 'a', status: 'completed'}, {content: 'b', status: 'pending'}], completed: 1, finished: false}])
    })

    it('displayText 替换全部正文，只插一次；没有正文时追加在末尾', () => {
        const parts: AiPart[] = [{type: 'text', id: 'a', text: '原文一'}, tool('t'), {type: 'text', id: 'b', text: '原文二'}]
        const texts = buildBlocks(parts, false, '展示').filter(block => block.type === 'text')
        expect(texts).toEqual([{type: 'text', key: 'text:a', text: '展示', live: false}])
        expect(buildBlocks([tool('t')], false, '展示').at(-1)).toMatchObject({type: 'text', text: '展示'})
    })
})

describe('toolState', () => {
    it('按确认与工具状态判断', () => {
        expect(toolState(tool('t', {status: 'running'}), confirm('t'), true)).toBe('confirming')
        expect(toolState(tool('t'), confirm('t', 'rejected'), false)).toBe('skipped')
        expect(toolState(tool('t'), confirm('t', 'expired'), false)).toBe('skipped')
        expect(toolState(tool('t', {status: 'running'}), null, true)).toBe('running')
        expect(toolState(tool('t', {status: 'running'}), null, false)).toBe('error')
        expect(toolState(tool('t', {status: 'error'}), null, true)).toBe('error')
        expect(toolState(tool('t'), confirm('t', 'approved'), false)).toBe('done')
    })
})

describe('工具参数', () => {
    it('doo 命令拼成命令行，其余格式化 JSON，解析不了原样', () => {
        expect(formatToolArgs('{"args":["task","list"]}')).toBe('doo task list')
        expect(formatToolArgs('{"q":1}')).toBe('{\n  "q": 1\n}')
        expect(formatToolArgs('{oops')).toBe('{oops')
        expect(formatToolArgs('')).toBe('')
    })

    it('单行描述取命令行或第一个文本值', () => {
        expect(toolSummary('{"args":["task","list"]}')).toBe('doo task list')
        expect(toolSummary('{"limit":5,"keyword":" 周报 "}')).toBe('周报')
        expect(toolSummary('{"limit":5}')).toBe('')
        expect(toolSummary('{oops')).toBe('{oops')
    })
})

describe('formatElapsed', () => {
    it('秒 / 分秒 / 时分秒', () => {
        expect(formatElapsed(-1)).toBe('0s')
        expect(formatElapsed(23_900)).toBe('23s')
        expect(formatElapsed(83_000)).toBe('1m 23s')
        expect(formatElapsed(3_723_000)).toBe('1h 2m 3s')
    })
})

describe('confirmTargets', () => {
    it('字符串原样，对象取名称 + #ID，最多 10 个', () => {
        const targets = ['甲', {name: '任务', id: 3}, {title: '文件'}, {id: 9}, {other: 1}, ...Array(10).fill('x')]
        expect(confirmTargets(confirm('c', 'pending', targets))).toEqual(['甲', '任务 #3', '文件', '#9', '{"other":1}', 'x', 'x', 'x', 'x', 'x'])
        expect(confirmTargets({...confirm('c'), targets: null as unknown as unknown[]})).toEqual([])
    })
})

describe('repairMarkdownTail', () => {
    it('补上没闭合的代码块', () => {
        expect(repairMarkdownTail('a\n```js\nconst x')).toBe('a\n```js\nconst x\n```')
    })

    it('没写完的表格先不显示', () => {
        expect(repairMarkdownTail('文字\n| a | b |')).toBe('文字')
        expect(repairMarkdownTail('文字\n| a | b |\n|---|---|\n| 1 | 2')).toBe('文字\n| a | b |\n|---|---|')
    })

    it('去掉结尾单独的符号与半截链接', () => {
        expect(repairMarkdownTail('段落\n-')).toBe('段落')
        expect(repairMarkdownTail('看 [文档](https://exa')).toBe('看 文档')
        expect(repairMarkdownTail('图 ![图')).toBe('图 ')
    })

    it('补上没闭合的强调，紧贴结尾的开头符号去掉', () => {
        expect(repairMarkdownTail('这是 **重点')).toBe('这是 **重点**')
        expect(repairMarkdownTail('这是 **')).toBe('这是 ')
        expect(repairMarkdownTail('代码 `x')).toBe('代码 `x`')
        expect(repairMarkdownTail('- 列表 *斜')).toBe('- 列表 *斜*')
    })
})

describe('splitTaskLists', () => {
    const list = '**待办**\n\n- [写周报](dootask://task/1) — 周五前\n- [评审](dootask://task/2/1)'

    it('连续 2 条任务链接切成任务列表段，带加粗标题', () => {
        expect(splitTaskLists(`开头\n${list}\n结尾`)).toEqual([
            {type: 'markdown', text: '开头'},
            {type: 'tasks', title: '待办', tasks: [{id: 1, name: '写周报', note: '周五前'}, {id: 2, name: '评审', note: ''}]},
            {type: 'markdown', text: '结尾'},
        ])
    })

    it('只有 1 条时按普通 Markdown，代码块内不切', () => {
        expect(splitTaskLists('- [写周报](dootask://task/1)')).toEqual([{type: 'markdown', text: '- [写周报](dootask://task/1)'}])
        const fenced = '```\n- [a](dootask://task/1)\n- [b](dootask://task/2)\n```'
        expect(splitTaskLists(fenced)).toEqual([{type: 'markdown', text: fenced}])
    })

    it('生成中：末尾 1 条也按列表，没写完的行作为待定行', () => {
        expect(splitTaskLists('- [写周报](dootask://task/1)', true)).toEqual([{type: 'tasks', title: '', tasks: [{id: 1, name: '写周报', note: ''}]}])
        expect(splitTaskLists('- [写周报](dootask://task/1)\n- [评', true)).toEqual([
            {type: 'tasks', title: '', tasks: [{id: 1, name: '写周报', note: ''}, {id: 0, name: '评', note: ''}]},
        ])
    })
})

describe('AI 时间显示', () => {
    // 2026-11-18 是周三
    const now = dayjs('2026-11-18 15:00:00')

    it('回复时间', () => {
        expect(formatReplyTime('2026-11-18 09:05:00', now)).toBe('09:05')
        expect(formatReplyTime('2026-11-16 08:00:00', now)).toMatch(/ 08:00$/)
        expect(formatReplyTime('2026-11-15 08:00:00', now)).toBe('11-15 08:00')
        expect(formatReplyTime('2025-11-15 08:00:00', now)).toBe('2025-11-15')
        expect(formatReplyTime(null, now)).toBe('')
        expect(formatReplyTime('oops', now)).toBe('')
    })

    it('历史会话时间', () => {
        expect(formatSessionTime('2026-11-18 09:05:00', now)).toBe('今天 09:05')
        expect(formatSessionTime('2026-11-17 23:59:00', now)).toBe('昨天 23:59')
        expect(formatSessionTime('2026-01-02 08:00:00', now)).toBe('01-02 08:00')
        expect(formatSessionTime('2025-01-02 08:00:00', now)).toBe('2025-01-02 08:00')
    })
})

describe('createInputHistory', () => {
    it('读完存储后翻看：↑ 先记下正在写的内容，↓ 翻回恢复', async () => {
        const history = createInputHistory('aiAssistant.inputHistory')
        const cursor = history.cursor()
        await vi.waitFor(() => expect(cursor.up('草稿')).toBe('旧二'))
        expect(cursor.up('')).toBe('旧一')
        expect(cursor.up('')).toBe('旧一')
        expect(cursor.down()).toBe('旧二')
        expect(cursor.down()).toBe('草稿')
        expect(cursor.down()).toBeNull()
    })

    it('追加时去重并接在读出的列表后', async () => {
        const history = createInputHistory('chat-input-history')
        history.push('旧一')
        history.push('')
        const cursor = history.cursor()
        await vi.waitFor(() => expect(cursor.up('')).toBe('旧一'))
        expect(cursor.up('')).toBe('旧二')
    })
})
