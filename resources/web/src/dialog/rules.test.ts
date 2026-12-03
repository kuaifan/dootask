import {describe, expect, it} from 'vitest'
import {compareDialogs, dialogNum, dialogTags, dialogUnread, dialogVisible, isAiBotDialog, isAiEmployeeDialog, isAssistantDialog, mergeDialog, silenceDisabled} from './rules'
import type {Dialog} from './types'

const d = (id: number, extra: Partial<Dialog> = {}): Dialog => ({id, type: 'group', name: `会话${id}`, last_at: '2026-11-01 10:00:00', ...extra})
const NOW = new Date('2026-11-10 12:00:00').getTime()
const DAY = 86_400_000
const ago = (days: number) => {
    const date = new Date(NOW - days * DAY)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:00`
}

describe('未读计数', () => {
    it('dialogUnread：免打扰默认不算未读，标记未读兜底', () => {
        expect(dialogUnread(d(1, {unread: 3}), false)).toBe(3)
        expect(dialogUnread(d(1, {unread: 3, silence: 1}), false)).toBe(0)
        expect(dialogUnread(d(1, {unread: 3, silence: 1}), true)).toBe(3)
        expect(dialogUnread(d(1, {mark_unread: 1}), false)).toBe(1)
    })

    it('dialogNum：免打扰只算 @', () => {
        expect(dialogNum(d(1, {unread: 5, silence: 1, mention: 2}))).toBe(2)
        expect(dialogNum(d(1, {unread: 5, silence: 1}))).toBe(0)
        expect(dialogNum(d(1, {unread: 5}))).toBe(5)
    })
})

describe('标签与类型', () => {
    it('任务群：已完成、已删除；项目群：已归档', () => {
        const task = d(1, {group_type: 'task', group_info: {complete_at: '2026-11-01', deleted_at: '2026-11-02'}})
        expect(dialogTags(task)).toEqual([{type: 'success', text: '已完成'}, {type: 'danger', text: '已删除'}])
        const project = d(2, {group_type: 'project', group_info: {complete_at: '2026-11-01', archived_at: '2026-11-02'}})
        expect(dialogTags(project)).toEqual([{type: 'default', text: '已归档'}])
        expect(dialogTags(d(3, {group_type: 'user', group_info: {deleted_at: 'x'}}))).toEqual([])
    })

    it('AI 机器人按邮箱识别', () => {
        expect(isAiBotDialog(d(1, {type: 'user', bot: 1, email: 'ai-openai@bot.system'}))).toBe(true)
        expect(isAiBotDialog(d(1, {type: 'user', bot: 1, email: 'system-msg@bot.system'}))).toBe(false)
        expect(isAssistantDialog(d(1, {type: 'user', bot: 1, email: 'ai-dooai@bot.system'}))).toBe(true)
        expect(isAssistantDialog(d(1, {type: 'user', bot: 1, email: 'ai-openai@bot.system'}))).toBe(false)
        expect(isAssistantDialog(d(1, {type: 'group', bot: 1, email: 'ai-dooai@bot.system'}))).toBe(false)
        expect(isAiBotDialog(d(1, {type: 'user', email: 'ai-openai@bot.system'}))).toBe(false)
        expect(isAiEmployeeDialog(d(1, {type: 'user', bot: 9, email: 'ai-employee-abc123def456@bot.system'}))).toBe(true)
        expect(isAiEmployeeDialog(d(1, {type: 'user', bot: 9, email: 'ai-dooai@bot.system'}))).toBe(false)
        expect(isAiEmployeeDialog(d(1, {type: 'group', bot: 9, email: 'ai-employee-abc123def456@bot.system'}))).toBe(false)
    })

    it('只有个人群和单聊能设免打扰', () => {
        expect(silenceDisabled(d(1, {group_type: 'project'}))).toBe(true)
        expect(silenceDisabled(d(1, {group_type: 'user'}))).toBe(false)
        expect(silenceDisabled(d(1, {type: 'user'}))).toBe(false)
    })
})

describe('dialogVisible', () => {
    it('当前会话、置顶、待办、未读一定显示', () => {
        const hidden = {hide: 1, last_at: null}
        expect(dialogVisible(d(1, hidden), 1, NOW)).toBe(true)
        expect(dialogVisible(d(1, {...hidden, top_at: '2026-11-01'}), 0, NOW)).toBe(true)
        expect(dialogVisible(d(1, {...hidden, todo_num: 1}), 0, NOW)).toBe(true)
        expect(dialogVisible(d(1, {...hidden, unread: 1}), 0, NOW)).toBe(true)
    })

    it('隐藏、没有消息、对方已删除不显示', () => {
        expect(dialogVisible(d(1, {hide: 1}), 0, NOW)).toBe(false)
        expect(dialogVisible(d(1, {last_at: null}), 0, NOW)).toBe(false)
        expect(dialogVisible(d(1, {dialog_delete: 1}), 0, NOW)).toBe(false)
    })

    it('任务完成 5 天后隐藏，从最后消息和完成时间较晚的算起', () => {
        const task = (complete: number, last: number) => d(1, {group_type: 'task', last_at: ago(last), group_info: {complete_at: ago(complete)}})
        expect(dialogVisible(task(4, 10), 0, NOW)).toBe(true)
        expect(dialogVisible(task(6, 10), 0, NOW)).toBe(false)
        expect(dialogVisible(task(6, 1), 0, NOW)).toBe(true)
    })

    it('项目群的完成时间不算，删除 2 天、归档 3 天后隐藏', () => {
        const project = (info: Dialog['group_info']) => d(1, {group_type: 'project', last_at: ago(10), group_info: info})
        expect(dialogVisible(project({complete_at: ago(10)}), 0, NOW)).toBe(true)
        expect(dialogVisible(project({deleted_at: ago(1)}), 0, NOW)).toBe(true)
        expect(dialogVisible(project({deleted_at: ago(3)}), 0, NOW)).toBe(false)
        expect(dialogVisible(project({archived_at: ago(2)}), 0, NOW)).toBe(true)
        expect(dialogVisible(project({archived_at: ago(4)}), 0, NOW)).toBe(false)
    })
})

describe('compareDialogs', () => {
    it('置顶 → 待办 → 草稿 → 最后消息时间', () => {
        const list = [
            d(1, {last_at: '2026-11-05 00:00:00'}),
            d(2, {last_at: '2026-11-01 00:00:00'}),
            d(3, {last_at: '2026-11-01 00:00:00', todo_num: 2}),
            d(4, {last_at: '2026-11-01 00:00:00', top_at: '2026-10-01 00:00:00'}),
            d(5, {last_at: '2026-11-02 00:00:00'}),
        ]
        const sorted = [...list].sort((a, b) => compareDialogs(a, b, id => id === 5))
        expect(sorted.map(({id}) => id)).toEqual([4, 3, 5, 1, 2])
    })
})

describe('mergeDialog', () => {
    const none = () => false

    it('服务端数据旧于本地时不覆盖未读和提及', () => {
        const original = d(1, {unread: 0, user_ms: 200})
        const merged = mergeDialog(original, {id: 1, unread: 5, mention: 1, name: '新名字', user_ms: 100}, none)
        expect(merged.unread).toBe(0)
        expect(merged.mention).toBeUndefined()
        expect(merged.name).toBe('新名字')
    })

    it('没带 user_ms 时照常覆盖未读', () => {
        expect(mergeDialog(d(1, {unread: 0, user_ms: 200}), {id: 1, unread: 5}, none).unread).toBe(5)
    })

    it('本地已读的 unread_one、mention_ids 剔除', () => {
        const read = (id: number) => id === 10
        const merged = mergeDialog(d(1, {unread_one: 5}), {id: 1, unread_one: 10, mention_ids: [10, 11]}, read)
        expect(merged.unread_one).toBe(5)
        expect(merged.mention_ids).toEqual([11])
    })

    it('最后消息比本地旧时不覆盖，last_force 例外且不留在数据里', () => {
        const original = d(1, {last_at: '2026-11-05 00:00:00', last_msg: {id: 9, dialog_id: 1, userid: 1}})
        const older = {id: 1, last_at: '2026-11-04 00:00:00', last_msg: {id: 8, dialog_id: 1, userid: 1}}
        expect(mergeDialog(original, older, none).last_msg?.id).toBe(9)
        const forced = mergeDialog(original, {...older, last_force: true}, none)
        expect(forced.last_msg?.id).toBe(8)
        expect('last_force' in forced).toBe(false)
    })
})
