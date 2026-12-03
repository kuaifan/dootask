/**
 * 页面操作里的业务操作（execute_action）：打开任务 / 会话 / 项目 / 文件、跳转功能页、关闭应用
 * - 只做前端导航，数据操作由 AI 直接调接口
 * - 操作名可以带 ID（open_task_358 → open_task + task_id: 358），也认 goto_ / navigate_to_ 前缀的别名
 */
import {goForward} from '@/app/navigation'
import {useFileStore} from '@/file/store'
import {closeLastApp, frontmostApp} from '@/microapp/host'
import {runCommand} from '@/shell/commands'
import {useFunctionsStore} from '@/system/functions'

type ActionParams = Record<string, unknown>
type ActionHandler = (params: ActionParams) => unknown

function requireId(params: ActionParams, key: string): number {
    const id = Number(params[key])
    if (!Number.isInteger(id) || id <= 0) {
        throw new Error(`缺少 ${key} 参数`)
    }
    return id
}

function openTask(params: ActionParams) {
    const id = requireId(params, 'task_id')
    runCommand('task.open', id)
    return {opened: true, task_id: id}
}

function openDialog(params: ActionParams) {
    const id = requireId(params, 'dialog_id')
    const msgId = Number(params.msg_id) || 0
    if (msgId > 0) {
        runCommand('dialog.locate', {dialogId: id, msgId})
    } else {
        runCommand('dialog.open', id)
    }
    return {opened: true, dialog_id: id}
}

function openProject(params: ActionParams) {
    const id = requireId(params, 'project_id')
    goForward({name: 'manage-project', params: {projectId: id}})
    return {navigated: true, project_id: id}
}

function openFolder(params: ActionParams) {
    const id = requireId(params, 'folder_id')
    goForward({name: 'manage-file', params: {folderId: id}})
    return {navigated: true, folder_id: id}
}

/** 文件列表只打开已在缓存里的文件，先拉一次；是文件夹时按文件夹打开 */
async function openFile(params: ActionParams) {
    const id = requireId(params, 'file_id')
    const file = await useFileStore().loadOne(id)
    if (file.type === 'folder') {
        goForward({name: 'manage-file', params: {folderId: id}})
    } else {
        goForward({name: 'manage-file', params: {folderId: file.pid, fileId: id}})
    }
    return {navigated: true, file_id: id}
}

function navigate(name: string, page: string): ActionHandler {
    return () => {
        goForward({name})
        return {navigated: true, page}
    }
}

function navigateToCalendar() {
    if (!useFunctionsStore().enabled('calendar')) {
        throw new Error('日历功能未启用')
    }
    goForward({name: 'manage-calendar'})
    return {navigated: true, page: 'calendar'}
}

function closeApp() {
    if (!frontmostApp()) {
        throw new Error('当前没有打开的应用')
    }
    closeLastApp()
    return {closed: true}
}

const HANDLERS: Record<string, ActionHandler> = {
    open_task: openTask,
    open_dialog: openDialog,
    open_project: openProject,
    open_file: openFile,
    open_folder: openFolder,
    navigate_to_dashboard: navigate('manage-dashboard', 'dashboard'),
    navigate_to_messenger: navigate('manage-messenger', 'messenger'),
    navigate_to_calendar: navigateToCalendar,
    navigate_to_files: navigate('manage-file', 'files'),
    close_app: closeApp,
}

const ALIASES: Record<string, string> = {
    goto_task: 'open_task',
    goto_project: 'open_project',
    goto_dialog: 'open_dialog',
    navigate_to_task: 'open_task',
    navigate_to_project: 'open_project',
    navigate_to_dialog: 'open_dialog',
}

const ID_PARAMS: Record<string, string> = {
    open_task: 'task_id',
    open_project: 'project_id',
    open_dialog: 'dialog_id',
    open_file: 'file_id',
    open_folder: 'folder_id',
}

/** 操作名 → 标准名和名字里带的参数（open_task_358 → open_task, {task_id: 358}；别名换成标准名） */
export function parseActionName(name: string): {action: string, params: ActionParams} {
    const match = name.match(/^([a-z_]+?)_(\d+)$/)
    const base = match ? match[1]! : name
    const action = ALIASES[base] ?? base
    if (match && ID_PARAMS[action]) {
        return {action, params: {[ID_PARAMS[action]]: Number(match[2])}}
    }
    return {action: ALIASES[name] ?? name, params: {}}
}

export async function executeAction(name: string, params: ActionParams = {}) {
    const parsed = parseActionName(name)
    const handler = HANDLERS[parsed.action]
    if (!handler) {
        throw new Error(`不支持的操作: ${name}。支持的操作: ${[...Object.keys(HANDLERS), ...Object.keys(ALIASES)].join(', ')}`)
    }
    try {
        const result = await handler({...parsed.params, ...params})
        return {success: true, action: parsed.action, result}
    } catch (error) {
        throw new Error(`执行操作失败: ${error instanceof Error ? error.message : String(error)}`)
    }
}
