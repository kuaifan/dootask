/**
 * 任务详情里改计划时间（主任务、子任务行、截止时间菜单、延期共用）
 * - 原来没有时间、带了备注（延期）、子任务原本跟随主任务时间时直接保存；前后都变化不到 1 分钟不保存
 * - 其余弹窗要求填修改 / 清除备注，然后查负责人时间冲突，再保存（保存前 updateTask 还会按主子任务关系确认）
 * - 冲突检查用 TaskDetail 里唯一的 TaskExistTips，经 provide / inject 拿到
 */
import {inject, provide, type InjectionKey} from 'vue'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import type {DateModel} from '@/ui/date'
import {useSystemStore} from '@/system/settings'
import {dayjs} from '@/utils/dayjs'
import {updateTask} from '../actions'
import {DEFAULT_WORK_TIME, toTimes, withWorkTime} from '../times'
import type {Task} from '../types'

export type ExistCheck = (options: {owners: number[], times: readonly string[], taskId?: number}) => Promise<boolean>

const EXIST_CHECK: InjectionKey<ExistCheck> = Symbol('taskExistCheck')

export function provideExistCheck(check: ExistCheck): void {
    provide(EXIST_CHECK, check)
}

export interface TimesEditOptions {
    /** 备注（延期时已填），有则不再弹窗 */
    desc?: string
    /** 子任务原本跟随主任务时间（行上不显示时间） */
    followParent?: boolean
}

/** 日期选择器选好的值 → [开始, 结束]（整天换成上下班时间） */
export function pickedTimes(value: DateModel): string[] {
    return withWorkTime(toTimes(value), useSystemStore().settings.task_default_time ?? DEFAULT_WORK_TIME)
}

const ownersOf = (task: Task) => (task.task_user ?? []).filter(user => user.owner === 1).map(user => user.userid)

/** 返回改时间的函数：times 为 [开始, 结束]，清除时为 []；提供方自身调用时可直接传入 check（同组件 inject 拿不到自己的 provide） */
export function useTimesEdit(existCheck?: ExistCheck) {
    const check = existCheck ?? inject(EXIST_CHECK, () => Promise.resolve(true))

    async function save(task: Task, times: string[], desc = '') {
        if (times[0] && times[1] && !await check({owners: ownersOf(task), times, taskId: task.id})) {
            return
        }
        try {
            const result = await updateTask({task_id: task.id, times: [times[0] ?? '', times[1] ?? '', desc]})
            if (result) {
                toast.success(result.msg)
            }
        } catch (error) {
            alertApiError(error)
        }
    }

    return async function editTimes(task: Task, times: string[], {desc = '', followParent = false}: TimesEditOptions = {}): Promise<void> {
        if (!task.start_at || desc || followParent) {
            return save(task, times, desc)
        }
        const unix = (time: string | null | undefined) => time ? dayjs(time).unix() : 0
        if (Math.abs(unix(task.start_at) - unix(times[0])) < 60 && Math.abs(unix(task.end_at) - unix(times[1])) < 60) {
            return
        }
        const sub = task.parent_id > 0
        const clear = !times[0] || !times[1]
        const title = clear ? (sub ? $L('清除子任务时间') : $L('清除任务时间')) : (sub ? $L('修改子任务时间') : $L('修改任务时间'))
        const placeholder = clear ? $L('请输入清除备注') : $L('请输入修改备注')
        await dialog.input({
            title,
            placeholder,
            okType: clear ? 'warning' : 'primary',
            onOk: value => {
                if (!value) {
                    return placeholder
                }
                void save(task, clear ? [] : times, value)
            },
        })
    }
}
