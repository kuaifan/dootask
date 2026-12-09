/**
 * 把任务交给 AI 员工（任务详情「添加 → 交给 AI 员工」）：员工显示在「协助人员」一栏，带状态标记
 *
 * - useTaskEmployee(taskId)：当前指派与可选员工；结果按任务 ID 缓存在 taskDetail store（内存），
 *   二次打开直接显示缓存并后台静默刷新，避免抖动；收到 aiTask 推送就地更新
 * - 负责人或指派人可以审阅：通过、再改改（写意见）、重试（没做成时）、收回
 */
import {computed, onScopeDispose, watch} from 'vue'
import {get, post} from '@/api/client'
import {useMicroAppStore} from '@/microapp/store'
import {onSocket} from '@/realtime/socket'
import {useTaskDetailStore} from '../detail'

export type TaskEmployeeStatus = 'working' | 'review' | 'help' | 'failed'

export interface TaskEmployeeOption {
    userid: number
    name: string
    avatar: string
    intro: string
}

export interface TaskAssignment {
    task_id: number
    employee: {userid: number, name: string, avatar: string}
    /** 指派人 */
    userid: number
    status: TaskEmployeeStatus
    /** 没做成的原因（已翻译） */
    error: string
    round: number
    updated_at: string | null
}

export interface TaskEmployeeDetail {
    assignment: TaskAssignment | null
    /** 我能交给的员工；已有指派、不能交（子任务、已完成、没有修改权限）时为空 */
    options: TaskEmployeeOption[]
}

export type TaskReviewAction = 'approve' | 'revise' | 'retry'

declare module '@/realtime/socket' {
    interface SocketMessages {
        aiTask: {data: {task_id: number, assignment: TaskAssignment | null}}
    }
}

export function useTaskEmployee(taskId: () => number) {
    const microApps = useMicroAppStore()
    const detailStore = useTaskDetailStore()
    let seq = 0

    const cached = computed(() => (microApps.aiVisible ? detailStore.employee(taskId()) : undefined))
    const assignment = computed(() => cached.value?.assignment ?? null)
    const options = computed(() => cached.value?.options ?? [])

    async function load() {
        const id = taskId()
        const current = ++seq
        if (!id || !microApps.aiVisible) {
            return
        }
        try {
            const {data} = await get<TaskEmployeeDetail>('employee/task', {task_id: id})
            if (current === seq) {
                detailStore.saveEmployee(id, data)
            }
        } catch {
            // 查不到（插件没起、没有权限）就不更新这一项
        }
    }

    watch([taskId, () => microApps.aiVisible], () => void load(), {immediate: true})

    onScopeDispose(onSocket('aiTask', ({data}) => {
        const id = taskId()
        if (data.task_id !== id) {
            return
        }
        if (data.assignment) {
            detailStore.saveEmployee(id, {assignment: data.assignment, options: []})
        } else {
            // 结束指派后先清掉旧指派，再静默重查可选员工
            detailStore.saveEmployee(id, {assignment: null, options: detailStore.employee(id)?.options ?? []})
            void load()
        }
    }))

    async function send(url: string, params: Record<string, unknown>): Promise<string> {
        const id = taskId()
        const {data, msg} = await post<TaskEmployeeDetail>(url, {task_id: id, ...params})
        detailStore.saveEmployee(id, data)
        return msg
    }

    return {
        assignment,
        options,
        assignable: computed(() => !assignment.value && options.value.length > 0),
        assign: (employeeUserid: number) => send('employee/task/assign', {employee_userid: employeeUserid}),
        review: (action: TaskReviewAction, feedback = '') => send('employee/task/review', {action, feedback}),
        cancel: () => send('employee/task/cancel', {}),
    }
}

export type TaskEmployee = ReturnType<typeof useTaskEmployee>
