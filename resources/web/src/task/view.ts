/**
 * 查看任务（宽屏弹窗 TaskModal、窄屏任务页 TaskPage 共用）
 * - 拉任务（含归档）；是主任务时再拉描述、附件、子任务，记浏览历史（子任务由调用方改开所在主任务）
 * - task.receive 打开后要弹出领取：先记下任务 ID，详情加载完取走
 * - 独立窗口打开（弹窗顶栏按钮、⌘ / Ctrl + 点击）
 */
import {ApiError} from '@/api/client'
import {openWindow} from '@/app/open'
import {singleWindowOptions} from '@/app/single'
import {apiUrl} from '@/platform/url'
import {dialog} from '@/ui/dialog'
import {loadTaskDetail} from './actions'
import type {TaskNav} from './detail/TaskDialogColumn.vue'
import {useTaskStore} from './store'
import type {Task} from './types'

const NAVS: TaskNav[] = ['dialog', 'log', 'handoff']

/** 地址参数里的讨论栏（navActive），不认识的按讨论 */
export function taskNavOf(value: unknown): TaskNav {
    return NAVS.includes(value as TaskNav) ? value as TaskNav : 'dialog'
}

/** 独立窗口打开任务（子任务开所在主任务；Electron 同一任务只开一个窗口，选项见 singleWindowOptions） */
export function openTaskWindow(id: number, nav: TaskNav = 'dialog'): void {
    const store = useTaskStore()
    const target = store.find(id)?.parent_id || id
    openWindow(apiUrl(`../single/task/${target}?navActive=${nav}`), {
        name: `task-${target}`,
        title: store.find(target)?.name || ' ',
        window: singleWindowOptions('task'),
    })
}

export async function loadTaskView(id: number): Promise<Task> {
    const data = await useTaskStore().loadOne(id, {archived: 'all'})
    if (data.parent_id === 0) {
        loadTaskDetail(id)
    }
    return data
}

/** 拉任务失败的提示（等用户点掉再关闭） */
export async function warnTaskError(error: unknown): Promise<void> {
    if (error instanceof ApiError) {
        if (!error.handled) {
            await dialog.warning(error.message)
        }
        return
    }
    console.warn(error)
}

let receiveId = 0

export function markReceive(id: number): void {
    receiveId = id
}

/** 这个任务是否要弹出领取（取走后清掉） */
export function takeReceive(id: number): boolean {
    const hit = receiveId === id
    if (hit) {
        receiveId = 0
    }
    return hit
}
