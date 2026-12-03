/**
 * 系统设置（system/setting 等）：表单数据、按标签分组的字段、读写接口
 * - 后端保存时整份覆盖，所以保存前先取最新全量，只把当前标签的字段换成表单里的再存，避免冲掉别人刚改的其他标签
 * - 保存全在「提交」时做：主设置成功后再存当前标签的附属设置，任一步失败都弹错误
 * - 项目标签另存列表模板、任务标签另存优先级、文件标签另存文件与 WebDAV 设置
 */
import {get, post} from '@/api/client'
import type {ImageValue} from '@/upload/image'

export const SYSTEM_TABS = ['general', 'account', 'project', 'task', 'message', 'file'] as const

export type SystemTab = typeof SYSTEM_TABS[number]

/** 旧版地址里的 tab 值 */
const LEGACY_TABS: Record<string, SystemTab> = {
    setting: 'general',
    taskPriority: 'task',
    columnTemplate: 'project',
    fileSetting: 'file',
}

/** 地址里的 tab 转成标签，认不出时停在基础设置 */
export function normalizeTab(value: unknown): SystemTab {
    const text = String(value ?? '')
    return (SYSTEM_TABS as readonly string[]).includes(text) ? text as SystemTab : LEGACY_TABS[text] ?? 'general'
}

/** 接口返回的系统设置（type=all） */
export type SystemSettingData = Record<string, unknown>

export type ProjectAddScope = 'all' | 'departmentOwner' | 'appoint'

/** type 而不是 interface：要能当 DooForm 的 model（Record） */
export type SystemForm = {
    system_alias: string
    login_logo: ImageValue[]
    system_welcome: string

    reg: string
    reg_identity: string
    reg_invite: string
    temp_account_alias: string
    login_code: string
    password_policy: string

    project_invite: string
    project_add_permission: ProjectAddScope[]
    project_add_userids: number[]
    department_owner_project_view: string

    auto_archived: string
    archived_day: number | null
    task_visible: string
    task_default_time: string[]
    task_user_limit: number | null
    unclaimed_task_reminder: string
    unclaimed_task_reminder_time: string
    project_task_handoff: string
    project_task_handoff_role: string
    project_task_handoff_candidates: string
    project_task_handoff_adjust: string
    project_task_handoff_note: string

    chat_information: string
    anon_message: string
    e2e_message: string
    msg_rev_limit: number | null
    msg_edit_limit: number | null
    all_group_mute: string
    all_group_autoin: string
    user_private_chat_mute: string
    user_group_chat_mute: string
    todo_set_permission: string

    convert_video: string
    compress_video: string
    image_compress: string
    image_quality: number | null
    image_save_local: string
    file_upload_limit: number | null
}

export const SCOPE_FIELDS: Record<SystemTab, (keyof SystemForm)[]> = {
    general: ['system_alias', 'login_logo', 'system_welcome'],
    account: ['reg', 'reg_identity', 'reg_invite', 'temp_account_alias', 'login_code', 'password_policy'],
    project: ['project_invite', 'project_add_permission', 'project_add_userids', 'department_owner_project_view'],
    task: [
        'auto_archived', 'archived_day', 'task_visible', 'task_default_time', 'task_user_limit',
        'unclaimed_task_reminder', 'unclaimed_task_reminder_time',
        'project_task_handoff', 'project_task_handoff_role', 'project_task_handoff_candidates', 'project_task_handoff_adjust', 'project_task_handoff_note',
    ],
    message: [
        'chat_information', 'anon_message', 'e2e_message', 'msg_rev_limit', 'msg_edit_limit',
        'all_group_mute', 'all_group_autoin', 'user_private_chat_mute', 'user_group_chat_mute', 'todo_set_permission',
    ],
    file: ['convert_video', 'compress_video', 'image_compress', 'image_quality', 'image_save_local', 'file_upload_limit'],
}

const NUMBER_FIELDS = ['archived_day', 'task_user_limit', 'msg_rev_limit', 'msg_edit_limit', 'image_quality', 'file_upload_limit'] as const

function toNumber(value: unknown): number | null {
    if (value === '' || value == null) {
        return null
    }
    const number = Number(value)
    return Number.isFinite(number) ? number : null
}

function toStrings(value: unknown): string[] {
    return Array.isArray(value) ? value.map(String) : []
}

/** 接口数据转表单：数字字段空值为 null，登录页 Logo 转成图片列表 */
export function toForm(data: SystemSettingData): SystemForm {
    const form: Record<string, unknown> = {}
    for (const field of Object.values(SCOPE_FIELDS).flat()) {
        form[field] = typeof data[field] === 'string' ? data[field] : ''
    }
    for (const field of NUMBER_FIELDS) {
        form[field] = toNumber(data[field])
    }
    const logo = String(data['login_logo'] ?? '')
    form['login_logo'] = logo ? [{url: logo, path: logo, thumb: logo}] : []
    form['project_add_permission'] = toStrings(data['project_add_permission'])
    form['project_add_userids'] = Array.isArray(data['project_add_userids']) ? data['project_add_userids'].map(Number) : []
    form['task_default_time'] = toStrings(data['task_default_time'])
    return form as unknown as SystemForm
}

/** 某个标签的字段转成接口参数：数字空值存空字符串，Logo 存路径 */
export function scopePayload(form: SystemForm, tab: SystemTab): SystemSettingData {
    const payload: SystemSettingData = {}
    for (const field of SCOPE_FIELDS[tab]) {
        const value = form[field]
        if (field === 'login_logo') {
            payload[field] = form.login_logo[0]?.path ?? ''
        } else {
            payload[field] = value === null ? '' : value
        }
    }
    return payload
}

/**
 * 「创建项目」勾选变化：「所有人」与其他范围互斥——原来是所有人时勾别的就去掉所有人，否则勾所有人就只留所有人；全不勾时回到所有人
 */
export function nextAddPermission(prev: ProjectAddScope[], value: ProjectAddScope[]): ProjectAddScope[] {
    let next = value
    if (value.includes('all') && value.length > 1) {
        next = prev.includes('all') ? value.filter(item => item !== 'all') : ['all']
    }
    return next.length > 0 ? next : ['all']
}

export async function fetchSystemSetting(): Promise<SystemSettingData> {
    const {data} = await post<SystemSettingData>('system/setting', {type: 'all'})
    return data
}

/** 只存一个标签的字段：先取全量再合并保存，返回保存后的全量 */
export async function saveSystemScope(form: SystemForm, tab: SystemTab): Promise<SystemSettingData> {
    const all = await fetchSystemSetting()
    const {data} = await post<SystemSettingData>('system/setting', {...all, ...scopePayload(form, tab), type: 'save'})
    return data
}

// ---- 列表模板 ----

export interface ColumnTemplateRow {
    name: string
    columns: string[]
}

export async function fetchColumnTemplates(): Promise<ColumnTemplateRow[]> {
    const {data} = await get<ColumnTemplateRow[]>('system/column/template')
    return Array.isArray(data) ? data.map(item => ({name: item.name, columns: toStrings(item.columns)})) : []
}

/** 名称或列表为空的行后端会丢掉 */
export async function saveColumnTemplates(list: ColumnTemplateRow[]): Promise<ColumnTemplateRow[]> {
    const {data} = await post<ColumnTemplateRow[]>('system/column/template', {
        type: 'save',
        list: list.map(item => ({name: item.name, columns: item.columns.join(',')})),
    })
    return Array.isArray(data) ? data : []
}

// ---- 任务优先级 ----

export interface PriorityRow {
    name: string
    priority: number | null
    days: number | null
    color: string
}

/** 新加一行的默认值；颜色存进优先级数据，是业务数据不随主题变 */
// eslint-disable-next-line local/no-hardcoded-color
export const NEW_PRIORITY: PriorityRow = {name: '', priority: 1, days: 1, color: '#84C56A'}

export interface PriorityList {
    rows: PriorityRow[]
    /** 默认选中的行下标 */
    defaultIndex: number
}

export async function fetchPriorities(): Promise<PriorityList> {
    const {data} = await get<{name: string, priority: number, days: number, color: string, is_default: number}[]>('system/priority')
    const list = Array.isArray(data) ? data : []
    return {
        rows: list.map(({name, priority, days, color}) => ({name, priority, days, color})),
        defaultIndex: Math.max(0, list.findIndex(item => item.is_default === 1)),
    }
}

export async function savePriorities({rows, defaultIndex}: PriorityList) {
    const {data} = await post<{name: string, priority: number, days: number, color: string, is_default: number}[]>('system/priority', {
        type: 'save',
        list: rows.map((row, index) => ({...row, is_default: index === defaultIndex ? 1 : 0})),
    })
    return Array.isArray(data) ? data : []
}

/** 删掉第 index 行后默认行的新下标：删的是默认行时落到第一行 */
export function defaultAfterRemove(defaultIndex: number, index: number): number {
    if (index === defaultIndex) {
        return 0
    }
    return index < defaultIndex ? defaultIndex - 1 : defaultIndex
}

// ---- 文件设置与 WebDAV ----

export type FileSettingForm = {
    permission_pack_type: string
    permission_pack_userids: number[]
    webdav_enabled: string
    webdav_permission_type: string
    webdav_permission_userids: number[]
    webdav_max_credentials: number | null
    webdav_default_expire_days: number | null
    webdav_max_expire_days: number | null
}

export interface FileSettingResult {
    form: FileSettingForm
    /** 同路径文件的组数，大于 0 时不能启用 WebDAV */
    conflicts: number
}

function fileForm(file: Record<string, unknown>, dav: Record<string, unknown>): FileSettingForm {
    const ids = (value: unknown) => Array.isArray(value) ? value.map(Number) : []
    return {
        permission_pack_type: String(file['permission_pack_type'] || 'all'),
        permission_pack_userids: ids(file['permission_pack_userids']),
        webdav_enabled: String(dav['webdav_enabled'] || 'close'),
        webdav_permission_type: String(dav['webdav_permission_type'] || 'all'),
        webdav_permission_userids: ids(dav['webdav_permission_userids']),
        webdav_max_credentials: toNumber(dav['webdav_max_credentials']),
        webdav_default_expire_days: toNumber(dav['webdav_default_expire_days']),
        webdav_max_expire_days: toNumber(dav['webdav_max_expire_days']),
    }
}

async function fetchConflictCount(): Promise<number> {
    const {data} = await get<{path_conflicts?: number}>('file/dav/adminstatus')
    return Number(data?.path_conflicts) || 0
}

export async function fetchFileSetting(): Promise<FileSettingResult> {
    const [file, dav, conflicts] = await Promise.all([
        get<Record<string, unknown>>('system/setting/file', {type: 'all'}),
        get<Record<string, unknown>>('file/dav/adminsetting', {type: 'all'}),
        fetchConflictCount(),
    ])
    return {form: fileForm(file.data, dav.data), conflicts}
}

/** WebDAV 设置也是整份覆盖（单文件上限等页面上没有的项不传会被重置），同样先取全量再合并 */
export async function saveFileSetting(form: FileSettingForm): Promise<FileSettingResult> {
    const {permission_pack_type, permission_pack_userids, ...webdav} = form
    const file = await post<Record<string, unknown>>('system/setting/file', {type: 'save', permission_pack_type, permission_pack_userids})
    const current = await get<Record<string, unknown>>('file/dav/adminsetting', {type: 'all'})
    const dav = await post<Record<string, unknown>>('file/dav/adminsetting', {...current.data, ...webdav, type: 'save'})
    return {form: fileForm(file.data, dav.data), conflicts: await fetchConflictCount()}
}

export interface DavConflictFile {
    id: number
    full_name: string
    can_open_location: boolean
    location_board: 'mine' | 'shared'
    location_parent_id: number
}

export interface DavConflict {
    owner: {userid: number, nickname: string, email: string}
    parent_id: number
    path: string
    files: DavConflictFile[]
}

export const CONFLICT_PAGE_SIZE = 20

export async function fetchDavConflicts(page: number): Promise<{list: DavConflict[], total: number, page: number}> {
    const {data} = await get<{current_page?: number, total?: number, data?: DavConflict[]}>('file/dav/conflicts', {page, pagesize: CONFLICT_PAGE_SIZE})
    return {list: data.data ?? [], total: Number(data.total) || 0, page: Number(data.current_page) || 1}
}

export async function renameDavConflict(id: number, name: string): Promise<string> {
    const {msg} = await post('file/dav/conflictrename', {id, name})
    return msg
}
