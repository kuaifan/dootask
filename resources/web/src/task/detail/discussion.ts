/**
 * 任务讨论
 * - useOpenDiscussion：进入任务讨论的会话页（窄屏任务页的讨论栏、讨论预览共用）：还没有讨论时先创建；opening 为正在打开
 * - useDiscussionWidth：横屏右侧讨论栏的宽度（拖动后记在 localStorage，讨论栏和骨架屏共用）
 * - hasDiscussionColumn：横屏时详情右侧有没有讨论栏；expandDiscussionColumn：任务弹窗里点讨论入口栏展开右侧讨论栏
 * - hasDiscussionEntry：有没有讨论入口（讨论栏、讨论入口栏）
 */
import {computed, ref} from 'vue'
import {useLocalStorage} from '@vueuse/core'
import {windowState} from '@/app/window-state'
import {alertApiError} from '@/api/feedback'
import {runCommand} from '@/shell/commands'
import {ensureTaskDialog} from '../actions'
import type {Task} from '../types'

export function useOpenDiscussion(task: () => Pick<Task, 'id' | 'dialog_id'>) {
    const opening = ref(false)

    async function open() {
        if (opening.value) {
            return
        }
        opening.value = true
        try {
            runCommand('dialog.open', await ensureTaskDialog(task()))
        } catch (error) {
            alertApiError(error)
        } finally {
            opening.value = false
        }
    }

    return {opening, open}
}

/** 负责人视角（只读）且还没有讨论时没有讨论入口 */
export function hasDiscussionEntry(task: Task): boolean {
    return !task['department_readonly'] || !!task.dialog_id
}

/** 任务弹窗里展开过右侧讨论栏的任务（记在 localStorage，最多 200 个）：之后再打开直接带右栏 */
const expandedTasks = useLocalStorage<number[]>('task.columnExpanded', [])

/** 横屏时详情右侧有没有讨论栏：独立窗口一直有；任务弹窗里已有讨论或展开过才有，否则详情下方是讨论入口栏 */
export function hasDiscussionColumn(task: Pick<Task, 'id' | 'dialog_id'>, modal: boolean): boolean {
    return windowState.landscape && (!modal || !!task.dialog_id || expandedTasks.value.includes(task.id))
}

export function expandDiscussionColumn(id: number): void {
    if (!expandedTasks.value.includes(id)) {
        expandedTasks.value = [id, ...expandedTasks.value].slice(0, 200)
    }
}

export function useDiscussionWidth() {
    const saved = useLocalStorage('task.dialogWidth', 0)
    return computed({
        get: () => saved.value || Math.min(450, Math.min(1200, windowState.width * 0.9) * 0.4),
        set: value => (saved.value = value),
    })
}
