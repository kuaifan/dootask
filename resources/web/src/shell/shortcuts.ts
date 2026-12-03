/**
 * 主框架快捷键（mac 用 ⌘，其他用 Ctrl；按着 Shift 时都不响应）
 * - Ctrl+Alt+L：下载内容（Electron）
 * - Ctrl+B 新建项目、Ctrl+F / Ctrl+/ 搜索、Ctrl+K / Ctrl+N 新建任务、Ctrl+U 创建群组、Ctrl+J 新会议
 * - Ctrl+S 保存当前任务（没有要保存的任务时不拦截，交给浏览器）
 * - Ctrl+, 进入设置
 * - Ctrl+I（AI 助手）由全局挂载的 AiAssistant.vue 自身监听，确保 Electron 独立子窗口同样生效
 */
import {useEventListener} from '@vueuse/core'
import {goForward} from '@/app/navigation'
import {isElectron} from '@/platform/env'
import {runCommand, type VoidCommand} from './commands'
import {openDownloadWindow} from './download-window'

/** 按下就拦截默认行为的 */
const COMMANDS: Partial<Record<string, VoidCommand>> = {
    KeyB: 'project.add',
    KeyF: 'search.open',
    Slash: 'search.open',
    KeyK: 'task.add',
    KeyN: 'task.add',
    KeyU: 'group.create',
    KeyJ: 'meeting.create',
}

/** 有实现处理了才拦截默认行为的 */
const OPTIONAL_COMMANDS: Partial<Record<string, VoidCommand>> = {
    KeyS: 'task.save',
}

function onKeydown(event: KeyboardEvent) {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey) {
        return
    }
    if (event.altKey) {
        if (event.code === 'KeyL' && isElectron) {
            event.preventDefault()
            openDownloadWindow()
        }
        return
    }
    const command = COMMANDS[event.code]
    if (command) {
        event.preventDefault()
        runCommand(command)
        return
    }
    const optional = OPTIONAL_COMMANDS[event.code]
    if (optional) {
        if (runCommand(optional)) {
            event.preventDefault()
        }
        return
    }
    if (event.code === 'Comma') {
        event.preventDefault()
        goForward({name: 'manage-setting'})
    }
}

export function useShortcuts(): void {
    useEventListener(document, 'keydown', onKeydown)
}
