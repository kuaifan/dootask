/**
 * 项目管理：设置、权限、成员、邀请、移交的数据与提交
 */
import {get, post} from '@/api/client'
import {useTaskStore} from '@/task/store'
import {useProjectStore, type Project} from '../store'

export type ArchiveMethod = 'system' | 'custom'
export type Switch = 'open' | 'close'

export interface ProjectSetting {
    name: string
    desc: string
    archive_method: ArchiveMethod
    archive_days: string | number
    task_template_share: Switch
    department_owner_view: Switch
}

export function settingOf(project: Project): ProjectSetting {
    const flag = (value: unknown): Switch => value === 'close' ? 'close' : 'open'
    return {
        name: project.name,
        desc: project.desc ?? '',
        archive_method: project['archive_method'] === 'custom' ? 'custom' : 'system',
        archive_days: (project['archive_days'] as number | undefined) ?? '',
        task_template_share: flag(project.task_template_share),
        department_owner_view: flag(project['department_owner_view']),
    }
}

export async function saveSetting(projectId: number, setting: ProjectSetting): Promise<string> {
    const {data, msg} = await post<Project>('project/update', {...setting, project_id: projectId})
    useProjectStore().save(data)
    return msg
}

/** 权限项：值为可操作的身份（1 项目负责人、2 项目成员、3 任务负责人、4 任务协助人） */
export const PERMISSION_KEYS = ['task_list_add', 'task_list_update', 'task_list_remove', 'task_list_sort', 'task_add', 'task_update', 'task_time', 'task_status', 'task_archived', 'task_remove', 'task_move'] as const
export type PermissionKey = typeof PERMISSION_KEYS[number]
export type Permissions = Record<PermissionKey, number[]>

export async function loadPermissions(projectId: number): Promise<Permissions> {
    const {data} = await get<{permissions: Permissions}>('project/permission', {project_id: projectId})
    return data.permissions
}

export async function savePermissions(projectId: number, permissions: Permissions): Promise<Permissions> {
    const {data} = await post<{permissions: Permissions}>('project/permission/update', {project_id: projectId, ...permissions})
    return data.permissions
}

/** 改了成员或负责人后重拉项目和项目任务 */
function reloadProject(projectId: number) {
    useProjectStore().loadOne(projectId).catch(() => {})
    useTaskStore().load({project_id: projectId}).catch(() => {})
}

/** 将被移除 / 被罢免的人 */
export function removedIds(before: readonly number[], after: readonly number[]): number[] {
    return before.filter(id => !after.includes(id))
}

/**
 * 保存成员：管理员一定是成员（并进 userid）；只有主负责人才传 deputy_userid
 */
export async function saveMembers(projectId: number, userids: readonly number[], deputyIds: readonly number[] | null): Promise<string> {
    const {msg} = await post('project/user', {
        project_id: projectId,
        userid: [...new Set([...userids, ...deputyIds ?? []])],
        ...deputyIds ? {deputy_userid: [...deputyIds]} : {},
    })
    reloadProject(projectId)
    return msg
}

export async function loadInvite(projectId: number, refresh: boolean): Promise<string> {
    const {data} = await get<{url: string}>('project/invite', {project_id: projectId, refresh: refresh ? 'yes' : 'no'})
    return data.url ?? ''
}

export async function transferProject(projectId: number, ownerId: number): Promise<string> {
    const {msg} = await get('project/transfer', {project_id: projectId, owner_userid: ownerId})
    reloadProject(projectId)
    return msg
}
