/**
 * 计划时间冲突：负责人在这段时间里已有的任务（project/task/easylists），按负责人、再按项目分组
 */
import type {TaskUser} from './types'

export interface ConflictTask {
    id: number
    name: string
    project_id: number
    project_name: string
    start_at: string
    end_at: string
    task_user?: TaskUser[]
}

export interface ConflictProject {
    project_id: number
    project_name: string
    list: ConflictTask[]
}

export interface ConflictOwner {
    userid: number
    projects: ConflictProject[]
}

/** 每个负责人名下的冲突任务（按项目分组）；没有冲突的负责人不出现 */
export function groupConflicts(owners: readonly number[], tasks: readonly ConflictTask[]): ConflictOwner[] {
    return owners.flatMap(userid => {
        const projects = new Map<number, ConflictProject>()
        for (const task of tasks) {
            if (!task.task_user?.some(user => user.owner && user.userid === userid)) {
                continue
            }
            let group = projects.get(task.project_id)
            if (!group) {
                group = {project_id: task.project_id, project_name: task.project_name, list: []}
                projects.set(task.project_id, group)
            }
            group.list.push(task)
        }
        return projects.size > 0 ? [{userid, projects: [...projects.values()]}] : []
    })
}
