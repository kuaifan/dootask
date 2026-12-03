/**
 * App 原生新建项目弹窗（见 bridge.md「新建项目」projectAdd.*）：表单在原生，这里给模板、提交与 AI 生成
 * - 竖屏且安装包带原生页时，命令 project.add 改开原生页 projectAdd（openNativeProjectAdd）
 * - 提交同网页 AddProjectModal：存进项目列表；原生弹窗收起后再经 projectAdd.open 打开新项目
 * - AI 生成（projectAdd.ai）：提示词与背景同网页，生成中经事件 projectAdd.ai 推送 {id, status, process, name, columns, error?}
 */
import {buildComposeSystem, emptyComposeText} from '@/ai/compose'
import {post} from '@/api/client'
import {goForward} from '@/app/navigation'
import {$L} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {parseProjectOutput, partialProjectOutput, projectBackground, projectMessages} from '@/project/ai'
import {useProjectStore, type Project} from '@/project/store'
import {useProjectTemplateStore} from '@/project/templates'
import {composeImages, composeModels, parseModel, startCompose, stopCompose, type ComposeStarted} from './ai-compose'
import {invalidParams} from './dialog-session'
import {shellEmit, shellOpenNative} from './shell'

/** AI 生成的发起方标识（只能停止自己发起的） */
const AI_OWNER = 'project-add'

interface AiParams {
    /** 用户这轮的要求，可空（按已填的内容直接生成） */
    prompt?: unknown
    model: unknown
    name?: unknown
    columns?: unknown
    conversationId?: unknown
    regenerateId?: unknown
    edited?: unknown
    images?: unknown
}

const texts = (value: unknown): string[] => Array.isArray(value) ? value.map(item => String(item).trim()).filter(Boolean) : []

export function openNativeProjectAdd(): boolean {
    return shellOpenNative('projectAdd')
}

async function submit({name, columns, flow}: {name: unknown, columns?: unknown, flow?: unknown}) {
    const {data: project, msg} = await post<Project>('project/add', {
        name: String(name ?? '').trim(),
        columns: texts(columns).join(','),
        flow: flow ? 'open' : 'close',
    })
    useProjectStore().save(project)
    return {projectId: project.id, msg}
}

/** 按要求与已填的名称、列表生成，可接着追问、重新生成最后一轮；返回 {id, conversationId, messageId} */
async function generate(params: AiParams): Promise<ComposeStarted> {
    const prompt = String(params.prompt ?? '').trim()
    const name = String(params.name ?? '')
    const columns = texts(params.columns)
    const conversationId = Number(params.conversationId) || 0
    const regenerateId = Number(params.regenerateId) || 0
    const images = composeImages(params.images)
    if (!parseModel(params.model) || (!prompt && !name.trim() && !columns.length && !conversationId && !regenerateId && !images.length)) {
        invalidParams()
    }
    const background = projectBackground({name, columns}, useProjectTemplateStore().columnTemplates)
    const text = prompt || emptyComposeText()
    return startCompose({
        owner: AI_OWNER,
        scope: 'project',
        scopeRef: '',
        model: String(params.model),
        text,
        system: buildComposeSystem(context => projectMessages(background, context), text),
        conversationId,
        regenerateId,
        edited: !!params.edited,
        images,
        onUpdate: (id, {text: raw, process, status, error}) => {
            if (status !== 'done') {
                shellEmit('projectAdd.ai', {id, status, process, ...partialProjectOutput(raw), ...error ? {error} : {}})
                return
            }
            const parsed = parseProjectOutput(raw)
            shellEmit('projectAdd.ai', parsed
                ? {id, status, process, ...parsed}
                : {id, status: 'error', process, ...partialProjectOutput(raw), error: $L('AI 内容解析失败，请重试')})
        },
    })
}

export function projectAddHandlers() {
    return {
        // 模板：项目的任务列表模板（不含空白模板，原生自己放在最前）
        'projectAdd.init': async () => {
            const templates = await useProjectTemplateStore().loadColumnTemplates().catch(() => [])
            return {
                templates: templates.map(item => ({name: item.name || '', columns: [...item.columns]})).filter(item => item.columns.length > 0),
                ai: useMicroAppStore().assistantVisible,
            }
        },
        'projectAdd.submit': submit,
        'projectAdd.open': ({projectId}: {projectId: unknown}) => {
            goForward({name: 'manage-project', params: {projectId: Number(projectId)}})
            return true
        },
        'projectAdd.aiModels': composeModels,
        'projectAdd.ai': generate,
        'projectAdd.aiCancel': async ({id}: {id: unknown}) => {
            await stopCompose(String(id), AI_OWNER)
            return true
        },
    }
}
