import {describe, expect, it, vi} from 'vitest'
import {dayjs} from '@/utils/dayjs'
import {categoryUnread, draftPreview, formatDialogTime, inCategory, lastSenderId, matchKeyword, todoText} from './list'
import type {Dialog, DialogMessage} from './types'

vi.mock('@/i18n', () => ({$L: (text: string) => text}))

const d = (id: number, extra: Partial<Dialog> = {}): Dialog => ({id, type: 'group', name: `会话${id}`, ...extra})
const msg = (extra: Partial<DialogMessage>): DialogMessage => ({id: 1, dialog_id: 1, userid: 7, type: 'text', msg: {}, ...extra} as DialogMessage)

describe('分类', () => {
    it('按群类型、单聊 / 机器人、@ 分组', () => {
        const task = d(1, {group_type: 'task'})
        const project = d(2, {group_type: 'project'})
        const group = d(3, {group_type: 'user'})
        const user = d(4, {type: 'user'})
        const bot = d(5, {type: 'user', bot: 1})
        expect(inCategory(task, 'task')).toBe(true)
        expect(inCategory(task, 'group')).toBe(false)
        expect(inCategory(project, 'project')).toBe(true)
        expect(inCategory(group, 'group')).toBe(true)
        expect(inCategory(user, 'user')).toBe(true)
        expect(inCategory(bot, 'user')).toBe(false)
        expect(inCategory(bot, 'bot')).toBe(true)
        expect(inCategory(d(6, {mention: 1}), '@')).toBe(true)
        expect(inCategory(user, 'mark')).toBe(false)
    })

    it('分类未读数：标注、@我 不显示', () => {
        const list = [d(1, {group_type: 'task', unread: 2}), d(2, {type: 'user', unread: 3, mention: 1})]
        expect(categoryUnread(list, '')).toBe(5)
        expect(categoryUnread(list, 'task')).toBe(2)
        expect(categoryUnread(list, '@')).toBe(0)
        expect(categoryUnread(list, 'mark')).toBe(0)
    })
})

describe('本地搜索', () => {
    it('匹配名称、拼音、最后消息（文本去标签、文件名），不分大小写', () => {
        expect(matchKeyword(d(1, {name: '研发群'}), '研发')).toBe(true)
        expect(matchKeyword(d(1, {pinyin: 'yanfaqun'}), 'YanFa')).toBe(true)
        expect(matchKeyword(d(1, {last_msg: msg({msg: {text: '<b>周报</b>'}})}), '周报')).toBe(true)
        expect(matchKeyword(d(1, {last_msg: msg({msg: {text: '<b>周报</b>'}})}), 'b>')).toBe(false)
        expect(matchKeyword(d(1, {last_msg: msg({type: 'file', msg: {name: '方案.pdf'}})}), 'pdf')).toBe(true)
    })
})

describe('显示文字', () => {
    const now = dayjs('2026-11-15 12:00:00')

    it('时间：今天、昨天、今年、更早', () => {
        expect(formatDialogTime('2026-11-15 09:05:00', now)).toBe('09:05')
        expect(formatDialogTime('2026-11-14 23:10:00', now)).toBe('昨天 23:10')
        expect(formatDialogTime('2026-03-02 08:00:00', now)).toBe('03-02')
        expect(formatDialogTime('2025-12-31 08:00:00', now)).toBe('2025-12-31')
        expect(formatDialogTime('', now)).toBe('')
    })

    it('草稿：图片换成 [图片]，去标签、解实体', () => {
        expect(draftPreview('<p>你好&amp;<img src="a.png"></p>')).toBe('你好&[图片]')
    })

    it('最后发送者：待办完成取最后完成的人', () => {
        expect(lastSenderId(msg({userid: 3}))).toBe(3)
        expect(lastSenderId(msg({userid: 3, type: 'todo', msg: {action: 'done', data: {done_userids: [9, 8]}}}))).toBe(9)
    })

    it('待办数：1 不显示，超过 999 显示 999+', () => {
        expect(todoText(1)).toBe('')
        expect(todoText(5)).toBe('5')
        expect(todoText(1200)).toBe('999+')
    })
})
