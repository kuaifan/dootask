import {describe, expect, it} from 'vitest'
import type {Dialog} from '../types'
import {canAddMember, canKickMember, memberRole, sortMembers} from './members'

const group = (patch: Partial<Dialog> = {}): Dialog => ({id: 1, type: 'group', group_type: 'user', owner_id: 1, deputy_ids: [2], ...patch})

describe('群成员规则', () => {
    it('身份：群主、管理员、成员', () => {
        const dialog = group()
        expect(memberRole(dialog, 1)).toBe('owner')
        expect(memberRole(dialog, 2)).toBe('deputy')
        expect(memberRole(dialog, 3)).toBe('member')
    })

    it('排序：群主 → 管理员 → 成员，同身份按加入时间', () => {
        const list = sortMembers(group(), [
            {userid: 4, created_at: '2026-01-02'},
            {userid: 2, created_at: '2026-01-05'},
            {userid: 3, created_at: '2026-01-01'},
            {userid: 1, created_at: '2026-01-09'},
        ])
        expect(list.map(item => item.userid)).toEqual([1, 2, 3, 4])
    })

    it('添加成员：全员群只有系统管理员；其他群群主、管理员，没有群主时所有人', () => {
        expect(canAddMember(group({group_type: 'all'}), 1, false)).toBe(false)
        expect(canAddMember(group({group_type: 'all'}), 3, true)).toBe(true)
        expect(canAddMember(group(), 2, false)).toBe(true)
        expect(canAddMember(group(), 3, false)).toBe(false)
        expect(canAddMember(group({owner_id: 0}), 3, false)).toBe(true)
    })

    it('移出：群主可移出除自己外所有人，管理员只能移出普通成员', () => {
        const dialog = group({deputy_ids: [2, 5]})
        expect(canKickMember(dialog, 1, 1)).toBe(false)
        expect(canKickMember(dialog, 1, 2)).toBe(true)
        expect(canKickMember(dialog, 2, 3)).toBe(true)
        expect(canKickMember(dialog, 2, 1)).toBe(false)
        expect(canKickMember(dialog, 2, 5)).toBe(false)
        expect(canKickMember(dialog, 3, 4)).toBe(false)
    })
})
