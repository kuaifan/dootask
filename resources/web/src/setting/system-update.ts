/**
 * 系统在线更新（system/update/*）：检查结果、更新任务状态，以及进度条的阶段、用时、不支持原因
 */
import {get, post} from '@/api/client'
import {$L} from '@/i18n'

export interface UpdateCheck {
    supported: boolean
    reason?: string
    has_update: boolean
    latest_version?: string
    current_version?: string
    /** 秒 */
    checked_at?: number
    has_local_changes?: boolean
    has_db_changes?: boolean
    changelog?: string
}

export type UpdateStatus = 'running' | 'success' | 'failed'

export interface UpdateTask {
    id?: string
    status?: UpdateStatus
    /** 阶段 key，结束后为 done */
    stage?: string
    from_version?: string
    to_version?: string
    /** 秒 */
    started_at?: number
    finished_at?: number
    error?: string
    backup_file?: string
    from_commit?: string
    current_version?: string
}

export interface UpdateStatusResult extends UpdateTask {
    /** 从 offset 起新增的日志 */
    log?: string
    offset?: number
}

export const UPDATE_STAGES = ['preparing', 'fetching', 'pulling_images', 'backup', 'pulling', 'composer', 'migrating', 'restarting', 'verifying'] as const

export function stageLabel(stage: typeof UPDATE_STAGES[number]): string {
    switch (stage) {
        case 'preparing': return $L('准备更新')
        case 'fetching': return $L('获取更新')
        case 'pulling_images': return $L('拉取镜像')
        case 'backup': return $L('备份数据库')
        case 'pulling': return $L('更新代码')
        case 'composer': return $L('安装依赖')
        case 'migrating': return $L('迁移数据库')
        case 'restarting': return $L('重启服务')
        case 'verifying': return $L('检查服务')
    }
}

export type StageState = 'finish' | 'process' | 'error' | 'wait'

export function stageState(stage: string, task: UpdateTask): StageState {
    const stages: readonly string[] = UPDATE_STAGES
    const index = stages.indexOf(stage)
    const current = task.stage === 'done' ? stages.length : stages.indexOf(task.stage ?? '')
    if (index < current) {
        return 'finish'
    }
    if (index === current) {
        if (task.status === 'failed') {
            return 'error'
        }
        return task.status === 'running' ? 'process' : 'finish'
    }
    return 'wait'
}

/** 用时 mm:ss；没结束时算到 nowSeconds */
export function taskDuration(task: UpdateTask, nowSeconds: number): string {
    const start = Number(task.started_at) || 0
    if (!start) {
        return ''
    }
    const seconds = Math.max(0, (Number(task.finished_at) || nowSeconds) - start)
    return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

export function rollbackCommand(task: UpdateTask): string {
    return `git reset --hard ${task.from_commit ? task.from_commit.substring(0, 12) : '<commit>'}`
}

/** 不支持在线更新的原因：标题 + 处理提示（提示里的 (*) 换成命令） */
export function unsupportedReason(reason: string | undefined): {title: string, hint: string} {
    const cmd = './cmd update'
    switch (reason) {
        case 'disabled':
            return {title: $L('在线更新已关闭'), hint: $L('如需开启，请联系运维人员调整服务器配置；也可在服务器上执行 (*) 更新系统', cmd)}
        case 'not_installed':
            return {title: $L('系统尚未完成安装'), hint: $L('请在服务器上执行 (*) 更新系统', cmd)}
        case 'no_git':
            return {title: $L('当前部署方式不支持在线更新'), hint: $L('请在服务器上执行 (*) 更新系统', cmd)}
        case 'detached_head':
            return {title: $L('当前代码不在任何分支上，无法在线更新'), hint: $L('请在服务器上执行 (*) 更新系统', cmd)}
        case 'fetch_failed':
            return {title: $L('无法连接代码仓库，请检查服务器网络或仓库地址'), hint: $L('也可在服务器上执行 (*) 更新系统', cmd)}
        case 'appstore_unavailable':
            return {title: $L('无法连接应用商店服务'), hint: $L('请检查应用商店服务是否正常运行，或在服务器上执行 (*) 更新系统', cmd)}
        case 'appstore_outdated':
            return {title: $L('应用商店服务版本过低，暂不支持在线更新'), hint: $L('请先在服务器上执行一次 (*)，之后即可在线更新', cmd)}
        default:
            return {title: $L('当前环境不支持在线更新'), hint: $L('请在服务器上执行 (*) 更新系统', cmd)}
    }
}

export async function fetchUpdateCheck(force: boolean): Promise<UpdateCheck> {
    const {data} = await get<UpdateCheck>('system/update/check', {force: force ? 1 : 0})
    return data
}

/** 服务重启期间会失败，调用方自己处理，不弹网络提示 */
export async function fetchUpdateStatus(offset: number): Promise<UpdateStatusResult> {
    const {data} = await get<UpdateStatusResult>('system/update/status', {offset}, {checkNetwork: false})
    return data
}

export async function startUpdate(password: string, version: string): Promise<{id: string, from_version?: string, to_version?: string}> {
    const {data} = await post<{id: string, from_version?: string, to_version?: string}>('system/update/start', {password, version})
    return data
}
