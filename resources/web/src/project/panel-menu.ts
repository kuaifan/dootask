/**
 * 项目页右上角「更多」菜单：按身份给出可用项
 * - 负责人视角（只读）：收藏 + 记录类
 * - 负责人 / 项目管理员：设置类、成员、邀请、收藏、记录类、归档；主负责人另有移交、删除
 * - 普通成员：任务标签、收藏、记录类、退出
 */
import type {Project} from './store'

type ManageCommand = 'setting' | 'permissions' | 'task_template' | 'task_tag' | 'custom_field' | 'workflow' | 'user' | 'invite'
type RecordCommand = 'favorite' | 'log' | 'archived_task' | 'deleted_task'
type DangerCommand = 'archived' | 'transfer' | 'delete' | 'exit'

export type ProjectMenuCommand = ManageCommand | RecordCommand | DangerCommand

export interface ProjectMenuItem {
    command: ProjectMenuCommand
    /** 前面加分隔线 */
    divided?: boolean
    danger?: boolean
}

export type ProjectRole = 'readonly' | 'owner' | 'deputy' | 'member'

export function projectRole(project: Project, myId: number): ProjectRole {
    if (project.department_readonly) {
        return 'readonly'
    }
    if (project.owner_userid === myId) {
        return 'owner'
    }
    return project.deputy_userids?.includes(myId) ? 'deputy' : 'member'
}

/** 负责人或项目管理员（可管理项目） */
export function canManageProject(role: ProjectRole): boolean {
    return role === 'owner' || role === 'deputy'
}

const RECORDS: ProjectMenuItem[] = [{command: 'log'}, {command: 'archived_task'}, {command: 'deleted_task'}]

export function projectMenu(role: ProjectRole): ProjectMenuItem[] {
    const favorite: ProjectMenuItem = {command: 'favorite', divided: true}
    if (role === 'readonly') {
        return [{command: 'favorite'}, {command: 'log', divided: true}, ...RECORDS.slice(1)]
    }
    if (role === 'member') {
        return [{command: 'task_tag'}, favorite, ...RECORDS, {command: 'exit', divided: true, danger: true}]
    }
    const items: ProjectMenuItem[] = [
        {command: 'setting'},
        {command: 'permissions'},
        {command: 'task_template'},
        {command: 'task_tag'},
        {command: 'custom_field'},
        {command: 'workflow'},
        {command: 'user', divided: true},
        {command: 'invite'},
        favorite,
        ...RECORDS,
        {command: 'archived', divided: true},
    ]
    if (role === 'owner') {
        items.push({command: 'transfer'}, {command: 'delete', danger: true})
    }
    return items
}

/** 头部展示的成员头像（不含主负责人）：项目管理员在前；超出时留前 max-1 个、省略号、最后一个 */
export function headerMembers(project: Project, max: number): Array<number | 'more'> {
    const deputies = project.deputy_userids ?? []
    const list = (project.project_user ?? [])
        .map(({userid}) => userid)
        .filter(userid => userid !== project.owner_userid)
        .sort((a, b) => Number(!deputies.includes(a)) - Number(!deputies.includes(b)))
    if (list.length <= max) {
        return list
    }
    return [...list.slice(0, max - 1), 'more', list[list.length - 1]!]
}
