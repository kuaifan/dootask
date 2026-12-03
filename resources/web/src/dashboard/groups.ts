/**
 * 个人视角的任务分组（列表、四象限、统计卡共用）
 * - 我负责的四组（超期 / 今日 / 待完成 / 待开始）把子任务挂到主任务下显示；数量不含刚勾完成、暂留原位的
 * - 列表布局只显示有任务的组；还有组时在末尾附上「本周完成」
 */
import {computed} from 'vue'
import {useProjectStore} from '@/project/store'
import {assistTasks, mergeSubTasks, weekCompleted, type DisplayTask} from '@/task/rules'
import {useTaskStore} from '@/task/store'
import type {Task} from '@/task/types'
import type {GroupType} from './rules'

export interface DashboardGroup {
    type: GroupType
    count: number
    list: Array<Task | DisplayTask>
}

export function useDashboardGroups() {
    const taskStore = useTaskStore()
    const projectStore = useProjectStore()

    const merge = (list: Task[]) => mergeSubTasks(list, id => taskStore.find(id))

    const assist = computed(() => assistTasks(taskStore.tasks, taskStore.completeTemps))
    const week = computed(() => weekCompleted(taskStore.tasks, taskStore.completeTemps, taskStore.now))

    const groups = computed<Record<Exclude<GroupType, 'completed'>, DashboardGroup>>(() => {
        const {overdue, today, todo, upcoming, counts} = taskStore.dashboard
        return {
            overdue: {type: 'overdue', count: counts.overdue, list: merge(overdue)},
            today: {type: 'today', count: counts.today, list: merge(today)},
            todo: {type: 'todo', count: counts.todo, list: merge(todo)},
            upcoming: {type: 'upcoming', count: counts.upcoming, list: merge(upcoming)},
            assist: {type: 'assist', count: assist.value.length, list: assist.value},
        }
    })

    /** 四象限 */
    const quadGroups = computed(() => [groups.value.overdue, groups.value.today, groups.value.todo, groups.value.assist])

    /** 列表布局：有任务的组 + 本周完成 */
    const listGroups = computed<DashboardGroup[]>(() => {
        const {overdue, today, todo, upcoming, assist: assisting} = groups.value
        const list = [overdue, today, todo, upcoming, assisting].filter(group => group.list.length > 0)
        if (list.length > 0 && week.value.length > 0) {
            list.push({type: 'completed', count: week.value.length, list: week.value})
        }
        return list
    })

    /** 全部清空时的缺省态：本周有完成 → completed；没项目也没任务 → new（新用户）；其余 idle */
    const emptyState = computed<'completed' | 'new' | 'idle'>(() => {
        if (week.value.length > 0) {
            return 'completed'
        }
        return projectStore.projects.length === 0 && !taskStore.tasks.some(task => !task.archived_at) ? 'new' : 'idle'
    })

    return {groups, quadGroups, listGroups, assist, week, emptyState}
}

/** 竖屏时某一栏在当前显示的任务里全为空就整栏隐藏 */
export function emptyColumns(list: Array<Task | DisplayTask>): {noPriority: boolean, noEnd: boolean} {
    return {
        noPriority: !list.some(task => task.p_name),
        noEnd: !list.some(task => task.end_at),
    }
}
