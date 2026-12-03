/**
 * 接上 App 共享 WebView 的壳（只在原生注入 SharedWebView 时）：
 * - 层状态里的会话弹窗、任务弹窗（恢复层时：会话弹窗直接设为当前会话，任务走 task.open）
 * - 原生打开应用页、转来应用里的命令（app-window.ts）
 * - App 应用窗口里不接（那里的 SharedWebView 是应用窗口的通道，见 platform/app-window.ts）
 * - 网页侧滑会退到别的层时不让侧滑
 * - 每次连上服务器、系统网络恢复时发 net.online（原生收到后补发排队的消息）
 * - 原生页的数据接口：会话、会话信息、用户资料、人员选择、任务、新建项目、AI、应用页胶囊的应用条
 * - 浮动按钮该不该显示的变化推给原生（全局浮动按钮）
 */
import {watch} from 'vue'
import {closeDialog, currentDialog, dialogModalOpen, showDialogModal} from '@/dialog/open'
import {isAppWindow} from '@/platform/app-window'
import {socketState} from '@/realtime/socket'
import {blockSwipeBack} from '@/shell/back'
import {runCommand} from '@/shell/commands'
import {useTaskStore} from '@/task/store'
import {installShell, registerShellHandlers, shellEmit, shellSwipeBlocked} from './shell'
import {setupSharedWebViewUser} from './user'
import {setupSharedWebViewAppWindow} from './app-window'
import {setupSharedWebViewDialog} from './dialog'
import {composeHandlers} from './ai-compose'
import {generateHandlers} from './ai-generate'
import {assistantHandlers, watchFloatVisible} from './assistant'
import {dialogInfoHandlers} from './dialog-info'
import {dialogEditorHandlers} from './editor-page'
import {microAppHandlers} from './microapp'
import {projectAddHandlers} from './project-add'
import {setupSharedWebViewTask} from './task'
import {sendHandlers} from './send'
import {userPickerHandlers} from './user-picker'
import {userProfileHandlers} from './user-profile'
import {userSelectHandlers} from './user-select'

export function setupSharedWebView(): void {
    if (isAppWindow) {
        return
    }
    const tasks = useTaskStore()
    const installed = installShell({
        dialogId: () => dialogModalOpen.value ? currentDialog.id : 0,
        setDialog: dialogId => dialogId > 0 ? showDialogModal(dialogId) : closeDialog(),
        taskId: () => tasks.viewing,
        setTask: taskId => {
            if (taskId > 0) {
                runCommand('task.open', taskId)
            } else {
                tasks.viewing = 0
            }
        },
    })
    if (!installed) {
        return
    }
    blockSwipeBack(shellSwipeBlocked)
    const online = () => shellEmit('net.online', {})
    watch(() => socketState.connected, connected => connected && online(), {immediate: true})
    window.addEventListener('online', online)
    setupSharedWebViewUser()
    setupSharedWebViewDialog()
    registerShellHandlers({...composeHandlers(), ...generateHandlers(), ...assistantHandlers(), ...dialogInfoHandlers(), ...dialogEditorHandlers(), ...userProfileHandlers(), ...userPickerHandlers(), ...userSelectHandlers(), ...sendHandlers(), ...projectAddHandlers(), ...microAppHandlers()})
    setupSharedWebViewTask()
    setupSharedWebViewAppWindow()
    watchFloatVisible()
}
