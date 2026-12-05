/**
 * AI 助手的页面上下文：当前页面是什么、在看哪个对象（任务、会话、项目、文件、文件夹、汇报……）
 * - 浮窗对话时显示在输入框上方，发送时作为 page_context 交给服务端（只给类型、ID、名称，详细数据由 AI 用工具自取）
 * - 来源依次看：任务弹窗、会话弹窗、打开的应用、搜索弹窗、主框架抽屉；都没有时按路由判断（routeContext，App 二级页面也按它）
 * - App 的应用页是原生页，主页面看不到，由原生带上应用入口（appPageContext）
 */
import type {RouteParamsGeneric, RouteRecordNameGeneric} from 'vue-router'
import {calendarRangeText} from '@/calendar/viewing'
import {currentDialog, dialogModalOpen} from '@/dialog/open'
import {useDialogStore} from '@/dialog/store'
import {useFileStore} from '@/file/store'
import {$L} from '@/i18n'
import type {MicroAppConfig} from '@/microapp/config'
import {appPageConfig, microAppState} from '@/microapp/host'
import {useProjectStore} from '@/project/store'
import {reportViewing} from '@/report/viewing'
import {searchViewing} from '@/search/viewing'
import {openDrawer, type DrawerName} from '@/shell/drawers'
import {useTaskStore} from '@/task/store'
import {activeDocumentSelection, activeSelectionFor} from './editor-bridge'
import {pageName} from './page-names'

/** 判断页面要看的路由部分（当前路由，或 router.resolve 出的二级页面路由） */
export interface PageRoute {
    name?: RouteRecordNameGeneric | null
    params: RouteParamsGeneric
}

/** 对象类型（也是发给服务端的 type）：任务附件、消息文件与文件中心的文件 ID 不通用，分开；app 为应用（ID 是应用 ID，如 okr） */
export type PageEntityType = 'task' | 'dialog' | 'project' | 'file' | 'folder' | 'task_file' | 'message_file' | 'report' | 'app'

/** 标签图标类型（与 App 原生 AiComposer 一致）：文件夹、任务附件、消息文件都用文件图标，应用和没有对象时为 page */
export type PageContextType = 'task' | 'dialog' | 'project' | 'file' | 'report' | 'page'

export interface PageContext {
    /** 同一页面同一对象的标识（用户移除标签后，页面变了才重新出现） */
    key: string
    /** 页面名（简体中文原文，显示时翻译） */
    pageLabel: string
    entity: {type: PageEntityType, id: number | string, name: string} | null
    /** 没有对象时页面里正在看的内容（搜索词、日历范围），显示在标签上并交给服务端 */
    title?: string
    /** 活跃编辑器里的当前划选文本（存在时显示字数并随 page_context 发给服务端） */
    selection?: {text: string, chars: number}
}

function page(key: string, pageLabel: string, title = ''): PageContext {
    return title ? {key, pageLabel, entity: null, title} : {key, pageLabel, entity: null}
}

function entity(type: PageEntityType, id: number | string, pageLabel: string, name: string): PageContext {
    return {key: `${type}:${id}`, pageLabel, entity: {type, id, name}}
}

function idOf(value: unknown): number {
    const id = Number(Array.isArray(value) ? value[0] : value)
    return Number.isInteger(id) && id > 0 ? id : 0
}

export function taskContext(taskId: number): PageContext {
    if (!taskId) {
        return page('task', '任务详情页')
    }
    return entity('task', taskId, '任务详情页', useTaskStore().find(taskId)?.name ?? '')
}

export function dialogContext(dialogId: number): PageContext {
    if (!dialogId) {
        return page('dialog', '对话页')
    }
    return entity('dialog', dialogId, '对话页', useDialogStore().find(dialogId)?.name ?? '')
}

/** 项目还没拉到时也带上 ID，名称拉到后补上 */
function projectContext(projectId: number): PageContext {
    if (!projectId) {
        return page('project-list', '项目列表页')
    }
    return entity('project', projectId, '项目详情页', useProjectStore().find(projectId)?.name ?? '')
}

/** 文件中心：带文件 ID 时是在看文件，否则是在看文件夹（根目录没有对象） */
function fileListContext(folderId: number, fileId: number): PageContext {
    const store = useFileStore()
    if (fileId) {
        return entity('file', fileId, '文件页', store.find(fileId)?.name ?? '')
    }
    if (folderId) {
        return entity('folder', folderId, '文件列表页', store.find(folderId)?.name ?? '')
    }
    return page('file-list', '文件列表页')
}

/** 文件独立页：参数是数字时为文件 ID，否则为分享码（只能给页面） */
function singleFileContext(codeOrFileId: unknown): PageContext {
    const id = idOf(codeOrFileId)
    return id ? entity('file', id, '文件页', useFileStore().find(id)?.name ?? '') : page('file', '文件页')
}

/** 名称由页面加载后登记（见 page-names）的对象 */
function namedContext(type: 'task_file' | 'message_file' | 'report', id: number, pageLabel: string): PageContext {
    return id ? entity(type, id, pageLabel, pageName(`${type}:${id}`)) : page(type, pageLabel)
}

function reportEditContext(reportId: number): PageContext {
    return reportId ? namedContext('report', reportId, '工作汇报编辑') : page('report-new', '新增报告')
}

/** 主框架抽屉（工作报告另看标签和里面打开的那层） */
const DRAWER_LABELS: Record<Exclude<DrawerName, 'report'>, string> = {
    favorite: '我的收藏',
    recent: '最近打开',
    team: '团队管理',
    allProject: '所有项目',
    complaint: '举报管理',
    archived: '已归档的项目',
    checkin: '签到管理',
    mybot: '我的机器人',
    meeting: '在线会议',
}

function drawerContext(name: DrawerName): PageContext {
    if (name !== 'report') {
        return page(`drawer:${name}`, DRAWER_LABELS[name])
    }
    if (reportViewing.editId !== null) {
        return reportEditContext(reportViewing.editId)
    }
    const detail = reportViewing.detail
    if (detail) {
        return entity('report', detail.id, '工作汇报详情', detail.title)
    }
    return reportViewing.tab === 'receive' ? page('report:receive', '收到的汇报') : page('report:my', '我的汇报')
}

/** 最后打开、还没在关的应用 */
function openedMicroApp(): MicroAppConfig | undefined {
    return microAppState.apps
        .filter(app => app.isOpen && !microAppState.closings.includes(app.name))
        .sort((a, b) => b.lastOpenAt - a.lastOpenAt)[0]
}

/** 应用：同一应用的不同菜单（name）算不同页面 */
function microAppContext(app: Pick<MicroAppConfig, 'id' | 'name' | 'title'>): PageContext {
    return {key: `app:${app.name}`, pageLabel: '应用', entity: {type: 'app', id: app.id, name: app.title}}
}

/** 应用（name 为应用入口）：主页面认识的给应用，否则只给页面 */
function namedAppContext(app: Pick<MicroAppConfig, 'id' | 'name' | 'title'> | undefined, name: string): PageContext {
    return app ? microAppContext(app) : page(`app:${name}`, '应用')
}

/** App 原生应用页（name 为应用入口） */
export function appPageContext(name: string): PageContext {
    return namedAppContext(appPageConfig(name), name)
}

function searchContext(keyword: string): PageContext {
    return page('search', '搜索页', keyword ? $L('搜索「(*)」', keyword) : '')
}

/** 设置子页（路由名 manage-setting-{path}） */
const SETTING_LABELS: Record<string, string> = {
    'manage-setting': '设置',
    'manage-setting-checkin': '签到设置',
    'manage-setting-personal': '个人设置',
    'manage-setting-password': '密码设置',
    'manage-setting-email': '修改邮箱',
    'manage-setting-language': '语言设置',
    'manage-setting-theme': '主题设置',
    'manage-setting-keyboard': '键盘设置',
    'manage-setting-delete': '删除帐号',
    'manage-setting-device': '登录设备',
    'manage-setting-version': '更新日志',
    'manage-setting-license': 'License Key',
    'manage-setting-system-update': '系统更新',
    'manage-setting-system': '系统设置',
}

/** 若当前页面实体对应的编辑器存在划选文本，或普通页面存在浏览器划选文本，则附带到上下文中 */
function attachSelection(context: PageContext | null): PageContext | null {
    if (!context) {
        return null
    }
    const targetType = context.entity?.type
        ?? (context.key === 'report-new' ? 'report' : null)
    const editorSelection = targetType ? activeSelectionFor(targetType, context.entity?.id ?? 0) : null
    const selection = editorSelection ?? activeDocumentSelection()
    return selection ? {...context, selection} : context
}

/** 当前页面的上下文；不认识的页面为 null */
export function pageContextOf(route: PageRoute): PageContext | null {
    const viewing = useTaskStore().viewing
    if (viewing > 0) {
        return attachSelection(taskContext(viewing))
    }
    if (dialogModalOpen.value && currentDialog.id > 0) {
        return attachSelection(dialogContext(currentDialog.id))
    }
    const app = openedMicroApp()
    if (app) {
        return attachSelection(microAppContext(app))
    }
    if (searchViewing.modalOpen) {
        return searchContext(searchViewing.modalKeyword)
    }
    if (openDrawer.value) {
        return attachSelection(drawerContext(openDrawer.value))
    }
    return attachSelection(routeContext(route))
}

/** 只按路由判断的上下文 */
export function routeContext(route: PageRoute): PageContext | null {
    const params = route.params
    const name = typeof route.name === 'string' ? route.name : ''
    if (name in SETTING_LABELS) {
        return page(name, SETTING_LABELS[name]!)
    }
    switch (name) {
        case 'manage-dashboard':
            return page('dashboard', '工作仪表盘')
        case 'manage-project':
            return projectContext(idOf(params['projectId']))
        case 'manage-project-invite':
            return page('project-invite', '加入项目')
        case 'manage-messenger':
            return currentDialog.id > 0 ? dialogContext(currentDialog.id) : page('messenger', '消息列表页')
        case 'manage-dialog':
        case 'single-dialog':
            return dialogContext(idOf(params['dialogId']))
        case 'manage-calendar':
            return page('calendar', '日历页', calendarRangeText.value)
        case 'manage-file':
            return fileListContext(idOf(params['folderId']), idOf(params['fileId']))
        case 'manage-application':
            return page('application', '应用中心')
        case 'manage-search':
            return searchContext(searchViewing.pageKeyword)
        case 'single-task':
        case 'single-task-content':
            return taskContext(idOf(params['taskId']))
        case 'single-file':
            return singleFileContext(params['codeOrFileId'])
        case 'single-file-task':
            return namedContext('task_file', idOf(params['fileId']), '任务附件页')
        case 'single-file-msg':
            return namedContext('message_file', idOf(params['msgId']), '消息文件页')
        case 'single-report-edit':
            return reportEditContext(idOf(params['reportEditId']))
        case 'single-report-detail':
            return namedContext('report', idOf(params['reportDetailId']), '工作汇报详情')
        case 'single-apps': {
            const appName = String(params['name'] ?? '')
            return namedAppContext(microAppState.apps.find(item => item.name === appName), appName)
        }
    }
    return null
}

const ICON_TYPES: Record<PageEntityType, PageContextType> = {
    task: 'task',
    dialog: 'dialog',
    project: 'project',
    file: 'file',
    folder: 'file',
    task_file: 'file',
    message_file: 'file',
    report: 'report',
    app: 'page',
}

export function pageContextType(context: PageContext): PageContextType {
    return context.entity ? ICON_TYPES[context.entity.type] : 'page'
}

/** 标签上显示的文字 */
export function pageContextLabel(context: PageContext): string {
    const base = context.entity?.name || context.title || $L(context.pageLabel)
    return context.selection ? $L('(*) · 已选中 (*) 字', base, context.selection.chars) : base
}

/** 发送时的 page_context：有对象时给对象类型、ID、名称（有划选文本时附带 selection）；没有对象时给页面名和正在看的内容 */
export function pageContextPayload(context: PageContext): {items: {type: string, id: string | number, title: string, selection?: string}[]} {
    const selection = context.selection?.text ? {selection: context.selection.text} : {}
    const entity = context.entity
    if (entity) {
        return {items: [{type: entity.type, id: entity.id, title: entity.name, ...selection}]}
    }
    return {items: [{type: context.pageLabel, id: '', title: context.title ?? '', ...selection}]}
}
