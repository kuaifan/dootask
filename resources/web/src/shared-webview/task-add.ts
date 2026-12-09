/**
 * App 原生新建任务页（见 bridge.md「任务」taskAdd.*）：表单状态都在原生，这里给默认的项目 / 列表、可选的项目与列表、模板与提交
 * - 默认放的位置、模板怎么排、模板共享规则同网页 TaskAdd
 * - 负责人、优先级、成员沿用任务详情的 task.members / task.priorities，冲突同 task.conflicts
 * - 提交成功后记住本次的项目与列表（下次的默认，并进选择器的「最近」）
 * - AI 生成（taskAdd.ai）：提示词与背景同网页 TaskAdd，生成中经事件 taskAdd.ai 推送执行过程、已写出的标题、说明（块结构）与子任务，完成或停止时另带说明 HTML
 */
import {buildComposeSystem, emptyComposeText} from '@/ai/compose'
import {get} from '@/api/client'
import {$L} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {router} from '@/app/router'
import type {ProjectColumn} from '@/project/columns'
import {resolveClientDefaultValue} from '@/project/fields/format'
import {useProjectFieldStore} from '@/project/fields/store'
import {useProjectStore, type Project} from '@/project/store'
import {useProjectTemplateStore, type TaskTemplate} from '@/project/templates'
import {msToServerTime} from '@/system/server-time'
import {useSystemStore} from '@/system/settings'
import {addTask} from '@/task/actions'
import {parseTaskOutput, partialTaskOutput, taskBackground, taskMessages, type TaskOutput} from '@/task/ai'
import {recentAddPlaces, rememberAddPlace, resolveAddTarget, templateChips} from '@/task/add'
import {useUserBasicStore} from '@/user/basic'
import {renderMarkdown} from '@/ui/markdown/render'
import {appLanguage, useUserStore} from '@/user/store'
import {composeImages, composeModels, parseModel, startCompose, stopCompose, type ComposeStarted} from './ai-compose'
import {loadNativeUsers, toNativeMember} from './data'
import {invalidParams} from './dialog-session'
import {markdownBlocks} from './msg-body'
import {shellEmit} from './shell'
import {ownerConflicts, priorityList} from './task-props'
import {toNativeCustomField} from './task-session'

/** 「更多」里每页几个模板 */
const TEMPLATE_PAGE_SIZE = 20
const PLACE_PAGE_SIZE = 100
const VISIBILITIES = [1, 2, 3]

interface PlacePage {
    data?: (Project & {project_column?: ProjectColumn[]})[]
    last_page?: number
}

interface SubtaskParams {
    name?: unknown
    owner?: unknown
    start?: unknown
    end?: unknown
}

interface SubmitParams {
    projectId: unknown
    columnId: unknown
    name: unknown
    content?: unknown
    owners?: unknown
    assists?: unknown
    start?: unknown
    end?: unknown
    priority?: unknown
    visibility?: unknown
    visibilityUsers?: unknown
    subtasks?: unknown
    templateId?: unknown
    customFields?: unknown
}

type SearchTemplate = TaskTemplate & {project_name?: string}

interface AiParams {
    /** 用户这轮的要求，可空（按已填的内容直接生成） */
    prompt?: unknown
    model: unknown
    name?: unknown
    /** 描述 HTML */
    content?: unknown
    templateId?: unknown
    hasOwner?: unknown
    hasTimes?: unknown
    priorityName?: unknown
    projectName?: unknown
    columnName?: unknown
    subtasks?: unknown
    /** 接着哪个会话追问（第一次生成不给） */
    conversationId?: unknown
    /** 重新生成哪条回复（prompt 给那一轮的要求） */
    regenerateId?: unknown
    /** 重新生成时改了那轮的要求 */
    edited?: unknown
    /** 这轮带的图片（compose.upload 返回的路径） */
    images?: unknown
}

/** AI 生成的发起方标识（只能停止自己发起的） */
const AI_OWNER = 'task-add'

const numbers = (value: unknown): number[] => Array.isArray(value) ? value.map(Number).filter(id => id > 0) : []

/** 开始、结束都有才算设了时间 */
function timesOf(start: unknown, end: unknown): string[] {
    return Number(start) > 0 && Number(end) > 0 ? [msToServerTime(Number(start)), msToServerTime(Number(end))] : []
}

/** 项目关闭共享模板时只用本项目的 */
function templateShare(projectId: number): boolean {
    return useProjectStore().find(projectId)?.task_template_share !== 'close'
}

function toNativeTemplate(item: SearchTemplate) {
    return {
        id: item.id,
        name: item.name || '',
        title: item.title || '',
        content: item.content || '',
        projectId: item.project_id,
        projectName: item.project_name || useProjectStore().find(item.project_id)?.name || '',
        customFields: item.custom_fields && typeof item.custom_fields === 'object' ? item.custom_fields : null,
    }
}

async function placeProjects() {
    const projects: {id: number, name: string, columns: {id: number, name: string}[]}[] = []
    for (let page = 1; ; page++) {
        const {data} = await get<PlacePage>('project/lists', {type: 'all', archived: 'no', getcolumn: 'yes', getstatistics: 'no', page, pagesize: PLACE_PAGE_SIZE})
        for (const item of data.data ?? []) {
            if (!item.department_readonly) {
                projects.push({id: item.id, name: item.name || '', columns: (item.project_column ?? []).map(({id, name}) => ({id, name: name || ''}))})
            }
        }
        if (page >= (data.last_page || 1)) {
            return projects
        }
    }
}

async function submit(params: SubmitParams) {
    const projectId = Number(params.projectId)
    const columnId = Number(params.columnId)
    const name = String(params.name ?? '').trim()
    const visibility = Number(params.visibility ?? 1)
    if (!(projectId > 0 && columnId > 0) || !name || !VISIBILITIES.includes(visibility)) {
        invalidParams()
    }
    const priority = (await priorityList()).find(item => item.priority === Number(params.priority))
    const templateId = Number(params.templateId) || 0
    const template = useProjectTemplateStore().taskTemplates.find(item => item.id === templateId)
    const subtasks = Array.isArray(params.subtasks) ? params.subtasks as SubtaskParams[] : []
    const custom = params.customFields && typeof params.customFields === 'object' && !Array.isArray(params.customFields)
        ? params.customFields as Record<string, unknown>
        : undefined
    const {data, msg} = await addTask({
        project_id: projectId,
        column_id: columnId,
        name,
        content: String(params.content ?? ''),
        owner: numbers(params.owners),
        assist: numbers(params.assists),
        times: timesOf(params.start, params.end),
        p_level: priority?.priority ?? 0,
        p_name: priority?.name ?? '',
        p_color: priority?.color ?? '',
        visibility_appoint: visibility,
        visibility_appointor: visibility === 3 ? numbers(params.visibilityUsers) : [],
        subtasks: subtasks.map(sub => ({
            name: String(sub.name ?? ''),
            owner: Number(sub.owner) > 0 ? [Number(sub.owner)] : [],
            times: timesOf(sub.start, sub.end),
        })),
        // 项目关闭共享模板时，别的项目的模板不算
        template_id: templateId && (templateShare(projectId) || template?.project_id === projectId) ? templateId : 0,
        ...custom && Object.keys(custom).length > 0 ? {custom_fields: custom} : {},
    })
    rememberAddPlace(projectId, columnId).catch(() => undefined)
    return {msg, id: data.id}
}

/** 推给原生的生成结果：说明转成块结构预览，结束（完成或停止）时另带 HTML 填进描述 */
function nativeOutput({title, description, subtasks}: TaskOutput, ended: boolean) {
    const userId = useUserStore().userId
    return {title, blocks: description ? markdownBlocks(description, userId) : [], subtasks, ...ended ? {content: description ? renderMarkdown(description) : ''} : {}}
}

/**
 * 按要求与已填的内容生成标题、说明与子任务，可接着追问、重新生成最后一轮；返回 {id, conversationId, messageId}
 * 内容经事件 taskAdd.ai 推送 {id, status, process, title, blocks, subtasks, content?, error?}
 */
async function generate(params: AiParams): Promise<ComposeStarted> {
    const prompt = String(params.prompt ?? '').trim()
    const name = String(params.name ?? '')
    const content = String(params.content ?? '')
    const conversationId = Number(params.conversationId) || 0
    const regenerateId = Number(params.regenerateId) || 0
    const images = composeImages(params.images)
    if (!parseModel(params.model) || (!prompt && !name.trim() && !content && !conversationId && !regenerateId && !images.length)) {
        invalidParams()
    }
    const template = useProjectTemplateStore().taskTemplates.find(item => item.id === Number(params.templateId))
    const background = taskBackground({
        name,
        content,
        template: template ? {name: template.name ?? '', content: template.content ?? ''} : null,
        hasOwner: !!params.hasOwner,
        hasTimes: !!params.hasTimes,
        priorityName: String(params.priorityName ?? ''),
        projectName: String(params.projectName ?? ''),
        columnName: String(params.columnName ?? ''),
        subtasks: Array.isArray(params.subtasks) ? params.subtasks.map(String) : [],
    })
    const text = prompt || emptyComposeText()
    return startCompose({
        owner: AI_OWNER,
        scope: 'task',
        scopeRef: '',
        model: String(params.model),
        text,
        system: buildComposeSystem(context => taskMessages(background, context), text),
        conversationId,
        regenerateId,
        edited: !!params.edited,
        images,
        onUpdate: (id, {text: raw, process, status, error}) => {
            if (status !== 'done') {
                shellEmit('taskAdd.ai', {id, status, process, ...nativeOutput(partialTaskOutput(raw), status === 'cancelled'), ...error ? {error} : {}})
                return
            }
            const parsed = parseTaskOutput(raw)
            shellEmit('taskAdd.ai', parsed
                ? {id, status, process, ...nativeOutput(parsed, true)}
                : {id, status: 'error', process, ...nativeOutput(partialTaskOutput(raw), false), error: $L('AI 内容解析失败，请重试')})
        },
    })
}

export function taskAddHandlers() {
    return {
        // 网页入口带来的项目 / 列表有效时优先，其次当前打开的项目
        'taskAdd.init': async ({projectId, columnId}: {projectId?: unknown, columnId?: unknown} = {}) => {
            const user = useUserStore()
            if (!(user.userId > 0) || !user.token) {
                throw new Error($L('请登录后继续...'))
            }
            const route = router.currentRoute.value
            const current = route.name === 'manage-project' ? Number(route.params['projectId']) || 0 : 0
            const target = await resolveAddTarget(Number(projectId) || 0, Number(columnId) || 0, current)
            const self = await useUserBasicStore().load(user.userId).catch(() => null)
            return {
                place: target ? {projectId: target.project.id, projectName: target.project.name || '', columnId: target.column.id, columnName: target.column.name || ''} : null,
                userId: user.userId,
                users: self ? [toNativeMember({...self, online: true})] : [],
                defaultTime: useSystemStore().settings.task_default_time || ['09:00', '18:00'],
                language: appLanguage(),
                ai: useMicroAppStore().assistantVisible,
            }
        },
        'taskAdd.places': async () => {
            const [projects, recent] = await Promise.all([placeProjects(), recentAddPlaces()])
            return {projects, recent}
        },
        'taskAdd.templates': async ({projectId}: {projectId: unknown}) => {
            const id = Number(projectId)
            const templates = await useProjectTemplateStore().loadTaskTemplates(id)
            const {list, more} = templateChips(templates, id, templateShare(id))
            const defaultId = templates.find(item => item.is_default && item.project_id === id)?.id ?? 0
            return {list: list.map(toNativeTemplate), more, defaultId}
        },
        'taskAdd.fields': async ({projectId}: {projectId: unknown}) => {
            const id = Number(projectId)
            if (!(id > 0)) {
                return {list: [], users: []}
            }
            const fields = (await useProjectFieldStore().load(id)).filter(field => field.enabled)
            const project = useProjectStore().find(id)
            const members = new Set((project?.project_user ?? []).map(item => item.userid))
            const userIds: number[] = []
            const list = fields.map(field => {
                const value = resolveClientDefaultValue(field, members)
                if (field.type === 'user' && Array.isArray(value)) {
                    for (const uid of value) {
                        if (Number(uid) > 0) {
                            userIds.push(Number(uid))
                        }
                    }
                }
                return toNativeCustomField(field, value)
            })
            return {list, users: await loadNativeUsers(userIds)}
        },
        'taskAdd.searchTemplates': async ({projectId, keyword, page}: {projectId: unknown, keyword?: unknown, page?: unknown}) => {
            const pageNo = Number(page) || 1
            const {data} = await get<{items?: SearchTemplate[], total?: number}>('project/task/template_search', {
                keyword: String(keyword ?? ''), current_project_id: Number(projectId), page: pageNo, page_size: TEMPLATE_PAGE_SIZE,
            })
            return {list: (data.items ?? []).map(toNativeTemplate), hasMore: pageNo * TEMPLATE_PAGE_SIZE < (data.total ?? 0)}
        },
        'taskAdd.conflicts': ({owners, start, end}: {owners?: unknown, start: unknown, end: unknown}) => ownerConflicts(numbers(owners), start, end),
        'taskAdd.submit': submit,
        'taskAdd.aiModels': composeModels,
        'taskAdd.ai': generate,
        'taskAdd.aiCancel': async ({id}: {id: unknown}) => {
            await stopCompose(String(id), AI_OWNER)
            return true
        },
    }
}
