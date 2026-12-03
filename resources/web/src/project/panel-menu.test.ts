import {describe, expect, it} from 'vitest'
import {headerMembers, projectMenu, projectRole} from './panel-menu'
import type {Project} from './store'

const project = (patch: Partial<Project> = {}): Project => ({id: 1, name: '项目', owner_userid: 1, deputy_userids: [2], ...patch})

describe('projectRole', () => {
    it('只读优先，其次主负责人、项目管理员、成员', () => {
        expect(projectRole(project({department_readonly: true}), 1)).toBe('readonly')
        expect(projectRole(project(), 1)).toBe('owner')
        expect(projectRole(project(), 2)).toBe('deputy')
        expect(projectRole(project(), 3)).toBe('member')
    })
})

describe('projectMenu', () => {
    const commands = (role: Parameters<typeof projectMenu>[0]) => projectMenu(role).map(({command}) => command)

    it('只读只有收藏和记录', () => {
        expect(commands('readonly')).toEqual(['favorite', 'log', 'archived_task', 'deleted_task'])
    })

    it('主负责人比项目管理员多移交和删除', () => {
        expect(commands('owner').slice(-3)).toEqual(['archived', 'transfer', 'delete'])
        expect(commands('deputy').at(-1)).toBe('archived')
        expect(commands('deputy')).toHaveLength(commands('owner').length - 2)
    })

    it('成员可以退出', () => {
        expect(commands('member')).toEqual(['task_tag', 'favorite', 'log', 'archived_task', 'deleted_task', 'exit'])
    })
})

describe('headerMembers', () => {
    const users = (ids: number[]) => ids.map(userid => ({userid}))

    it('去掉主负责人，项目管理员在前', () => {
        expect(headerMembers(project({project_user: users([1, 3, 2])}), 8)).toEqual([2, 3])
    })

    it('超出时留前几个、省略号和最后一个', () => {
        expect(headerMembers(project({deputy_userids: [], project_user: users([1, 3, 4, 5, 6])}), 3)).toEqual([3, 4, 'more', 6])
    })
})
