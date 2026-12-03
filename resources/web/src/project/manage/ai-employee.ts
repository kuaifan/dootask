/**
 * 项目里的员工（项目设置 → AI 员工）：放进、换掉、移除，开关四项职责；保存的人成为开启人
 */
import {get, post} from '@/api/client'

export const DUTY_KEYS = ['weekly_report', 'risk_check', 'task_complete', 'answer'] as const
export type DutyKey = typeof DUTY_KEYS[number]
export type ProjectDuties = Record<DutyKey, boolean>

export interface ProjectEmployeeOption {
    userid: number
    name: string
    avatar: string
    intro?: string
}

export interface ProjectEmployeeDetail {
    employee: ProjectEmployeeOption | null
    enabler: {userid: number, nickname: string} | null
    duties: ProjectDuties
    /** 职责暂停的原因（已翻译），空为正常 */
    paused: string
    options: ProjectEmployeeOption[]
    proactive_enabled: boolean
}

export interface ProjectEmployeeForm {
    employee_userid: number
    duties: ProjectDuties
}

export function loadProjectEmployee(projectId: number): Promise<ProjectEmployeeDetail> {
    return get<ProjectEmployeeDetail>('employee/project', {project_id: projectId}).then(({data}) => data)
}

export function formOf(detail: ProjectEmployeeDetail): ProjectEmployeeForm {
    return {employee_userid: detail.employee?.userid ?? 0, duties: {...detail.duties}}
}

/** 要不要保存：改了员工或职责，或职责暂停着（重新保存改由自己开启） */
export function employeeChanged(detail: ProjectEmployeeDetail, form: ProjectEmployeeForm): boolean {
    const before = formOf(detail)
    if (before.employee_userid !== form.employee_userid) {
        return true
    }
    if (!form.employee_userid) {
        return false
    }
    return !!detail.paused || DUTY_KEYS.some(key => before.duties[key] !== form.duties[key])
}

/** 下拉里的员工：能放进项目的 + 已经放着的（当前用户不在它的服务范围时也要显示出来） */
export function employeeChoices(detail: ProjectEmployeeDetail): ProjectEmployeeOption[] {
    const current = detail.employee
    return current && !detail.options.some(item => item.userid === current.userid) ? [current, ...detail.options] : detail.options
}

export async function saveProjectEmployee(projectId: number, form: ProjectEmployeeForm): Promise<ProjectEmployeeDetail> {
    const {data} = await post<ProjectEmployeeDetail>('employee/project/save', {project_id: projectId, ...form})
    return data
}
