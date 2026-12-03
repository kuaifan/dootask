/**
 * App 原生任务详情页与新建任务页的数据接口（见 bridge.md「任务」）：订阅、操作与描述、属性、附件与动态、新建
 * 竖屏时任务详情是原生页，横屏仍用网页任务弹窗（task.open 由 openNativeTask 决定）
 */
import {registerShellHandlers, registerShellPreload} from './shell'
import {taskAddHandlers} from './task-add'
import {taskItemsHandlers} from './task-items'
import {taskOpsHandlers} from './task-ops'
import {taskPropsHandlers} from './task-props'
import {taskMovePreload, taskPreload, taskSessionHandlers} from './task-session'

export function setupSharedWebViewTask(): void {
    registerShellPreload('task', taskPreload)
    registerShellPreload('taskMove', taskMovePreload)
    registerShellHandlers({
        ...taskSessionHandlers(),
        ...taskOpsHandlers(),
        ...taskPropsHandlers(),
        ...taskItemsHandlers(),
        ...taskAddHandlers(),
    })
}
