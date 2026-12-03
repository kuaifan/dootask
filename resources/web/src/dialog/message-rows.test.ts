import {describe, expect, it, vi} from 'vitest'
import {buildRows, emojiSize, findGaps, isSelectable, isSystemMessage, matchType, positionHint} from './message-rows'
import type {DialogWithdraw} from './drafts'
import type {Dialog, DialogMessage} from './types'

vi.mock('@/i18n', () => ({$L: (text: string, ...args: unknown[]) => args.reduce<string>((acc, arg) => acc.replace('(*)', String(arg)), text)}))

const m = (id: number, extra: Partial<DialogMessage> = {}): DialogMessage => ({id, dialog_id: 1, userid: 2, type: 'text', msg: {text: `<p>${id}</p>`}, ...extra})
const w = (id: number, extra: Partial<DialogWithdraw> = {}): DialogWithdraw => ({id, dialog_id: 1, msg: {text: '撤回的'}, time: 0, ...extra})
const options = {dialogId: 1, msgId: 0, type: '' as const, userId: 9, sessionId: 0}
const ids = (rows: DialogMessage[]) => rows.map(({id}) => id)

describe('显示哪些消息', () => {
    it('只要当前会话的，按 ID 正序', () => {
        expect(ids(buildRows([m(3), m(1), m(2, {dialog_id: 5})], [], options))).toEqual([1, 3])
    })

    it('AI 私聊只要当前分段的（没有分段的消息总显示）', () => {
        const list = [m(1, {session_id: 7}), m(2, {session_id: 8}), m(3), m(4, {session_id: 7})]
        expect(ids(buildRows(list, [], {...options, sessionId: 7}))).toEqual([1, 3, 4])
        expect(ids(buildRows(list, [], options))).toEqual([1, 2, 3, 4])
    })

    it('按类型筛选：标注、待办、链接按标记，其余按分类', () => {
        expect(matchType(m(1, {tag: 3}), 'tag')).toBe(true)
        expect(matchType(m(1), 'todo')).toBe(false)
        expect(matchType(m(1, {mtype: 'image'}), 'image')).toBe(true)
        expect(matchType(m(1, {mtype: 'file'}), 'image')).toBe(false)
        expect(matchType(m(1), '')).toBe(true)
    })

    it('回复列表只有这条消息和它的回复', () => {
        const rows = buildRows([m(1), m(2, {reply_id: 1}), m(3), m(4, {reply_id: 3})], [], {...options, msgId: 1})
        expect(ids(rows)).toEqual([1, 2])
    })

    it('撤回占位只在已加载范围内、且是全部消息时显示', () => {
        const withdraws = [w(5, {prev_id: 4}), w(1), w(7, {dialog_id: 2})]
        const rows = buildRows([m(3), m(6)], withdraws, options)
        expect(ids(rows)).toEqual([3, 5, 6])
        expect(rows[1]).toMatchObject({type: 'withdraw', userid: 9, prev_id: 4})
        expect(ids(buildRows([m(3), m(6)], withdraws, {...options, type: 'text'}))).toEqual([])
    })
})

describe('断档', () => {
    it('相邻两条 prev_id / next_id 对不上时有断档，首尾不算', () => {
        const rows = [m(1, {prev_id: 0}), m(5, {prev_id: 3}), m(6, {next_id: 8}), m(9)]
        expect(findGaps(rows, 0)).toEqual([])
        expect(findGaps(rows, 1)).toEqual([{prev_id: 3}])
        expect(findGaps(rows, 2)).toEqual([{next_id: 8}])
        expect(findGaps([m(1, {prev_id: 0, next_id: 2})], 0)).toEqual([])
    })
})

describe('消息分类', () => {
    it('系统消息不能多选；接龙、投票、模板也不能', () => {
        expect(isSystemMessage(m(1, {type: 'notice'}))).toBe(true)
        expect(isSelectable(m(1, {type: 'withdraw'}))).toBe(false)
        expect(isSelectable(m(1, {type: 'vote'}))).toBe(false)
        expect(isSelectable(m(1))).toBe(true)
    })

    it('纯表情：表情包或 1–3 个 emoji；有回复、有表情回应时不算', () => {
        expect(emojiSize(m(1, {msg: {text: '<img class="emoticon" src="a.png">'}}))).toBe('emoticon')
        expect(emojiSize(m(1, {msg: {text: '<p>😀😀</p>'}}))).toBe(2)
        expect(emojiSize(m(1, {msg: {text: '<p>❤️</p>'}}))).toBe(1)
        expect(emojiSize(m(1, {msg: {text: '<p>😀😀😀😀</p>'}}))).toBe(0)
        expect(emojiSize(m(1, {msg: {text: '<p>好😀</p>'}}))).toBe(0)
        expect(emojiSize(m(1, {reply_id: 3, msg: {text: '<p>😀</p>'}}))).toBe(0)
        expect(emojiSize(m(1, {emoji: [{symbol: '👍', userids: [1]}], msg: {text: '<p>😀</p>'}}))).toBe(0)
    })
})

describe('定位提示', () => {
    const d = (extra: Partial<Dialog>): Dialog => ({id: 1, type: 'group', ...extra})

    it('第一条未读在画面上方时提示未读数', () => {
        expect(positionHint(d({unread: 5, unread_one: 10}), 3, 10)).toEqual({type: 'unread', label: '未读消息3条', msgId: 10})
        expect(positionHint(d({unread: 5, unread_one: 10}), 5, 0)).toBeNull()
        expect(positionHint(d({unread: 2, unread_one: 10}), 0, 10)).toBeNull()
    })

    it('有 @我 时优先提示 @我', () => {
        expect(positionHint(d({unread: 5, unread_one: 10, mention: 1, mention_ids: [12]}), 5, 10)).toEqual({type: 'mention', label: '@我的消息', msgId: 12})
    })
})
