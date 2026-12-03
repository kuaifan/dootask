/**
 * 把任务交给 AI 员工（任务详情「添加 → 交给 AI 员工」）：员工显示在「协助人员」一栏，带状态标记
 *
 * - useTaskEmployee(taskId)：当前指派与可选员工；装了 AI 应用才查，换任务重查，收到 aiTask 推送就地更新
 * - 负责人或指派人可以审阅：通过、再改改（写意见）、重试（没做成时）、收回
 */
import {computed, onScopeDispose, ref, watch} from 'vue'
import {get, post} from '@/api/client'
import {useMicroAppStore} from '@/microapp/store'
import {onSocket} from '@/realtime/socket'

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

interface TaskEmployeeDetail {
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
    const assignment = ref<TaskAssignment | null>(null)
    const options = ref<TaskEmployeeOption[]>([])
    let seq = 0

    function apply(detail: TaskEmployeeDetail) {
        assignment.value = detail.assignment
        options.value = detail.options
    }

    async function load() {
        const id = taskId()
        const current = ++seq
        assignment.value = null
        options.value = []
        if (!id || !microApps.aiVisible) {
            return
        }
        try {
            const {data} = await get<TaskEmployeeDetail>('employee/task', {task_id: id})
            if (current === seq) {
                apply(data)
            }
        } catch {
            // 查不到（插件没起、没有权限）就不显示这一项
        }
    }

    watch([taskId, () => microApps.aiVisible], () => void load(), {immediate: true})

    onScopeDispose(onSocket('aiTask', ({data}) => {
        if (data.task_id !== taskId()) {
            return
        }
        if (data.assignment) {
            assignment.value = data.assignment
            options.value = []
        } else {
            // 结束指派后可选员工要重新查
            void load()
        }
    }))

    async function send(url: string, params: Record<string, unknown>): Promise<string> {
        const {data, msg} = await post<TaskEmployeeDetail>(url, {task_id: taskId(), ...params})
        apply(data)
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
