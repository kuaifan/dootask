/**
 * App 原生的通用 AI 生成弹窗（见 resources/app/docs/ai-assistant/plan.md「二期」、bridge.md「AI 生成弹窗」aiGenerate.*）
 * - 网页的 ai.assistant 生成类场景（新建项目、汇报整理、汇报分析、微应用）在 App 竖屏时改开原生页 aiGenerate
 * - 调用方的 onBeforeSend / onRender / onApply 留在网页：按打开时的 session 存下请求，原生经桥接发起生成、停止、应用
 * - 内容经事件 aiGenerate.update 推送 {session, id, status, process, blocks, error?}，blocks 为展示文字（onRender，没有时为原文）转成的块
 * - 每次打开都是新的生成会话（不按 sessionRef 恢复网页弹窗里的旧会话）
 */
import {buildComposeSystem, COMPOSE_SCOPES, emptyComposeText} from '@/ai/compose'
import type {AiApplyResult, AiAssistantRequest} from '@/ai/assistant'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import {useUserStore} from '@/user/store'
import {composeImages, composeModels, parseModel, startCompose, stopCompose, stopComposes} from './ai-compose'
import {invalidParams} from './dialog-session'
import {markdownBlocks} from './msg-body'
import {shellEmit, shellOpenNative} from './shell'

interface GenerateSession {
    request: AiAssistantRequest
    /** 生成 id → 应用时交给 onApply 的结果（随生成更新） */
    results: Map<string, AiApplyResult>
}

const sessions = new Map<string, GenerateSession>()
let sessionSeq = 0

/** App 竖屏时把生成类的 ai.assistant 交给原生弹窗；打开了返回 true，否则调用方照旧走网页弹窗 */
export function openNativeGenerate(request: AiAssistantRequest): boolean {
    if (!(request.sessionKey in COMPOSE_SCOPES)) {
        return false
    }
    const session = `generate-${++sessionSeq}`
    sessions.set(session, {request, results: new Map()})
    if (!shellOpenNative('aiGenerate', {session})) {
        sessions.delete(session)
        return false
    }
    return true
}

function requireGenerate(session: unknown): GenerateSession {
    const entry = sessions.get(String(session))
    if (!entry) {
        invalidParams()
    }
    return entry
}

/** 展示文字：调用方 onRender 给的，没有时为原文 */
function displayText(request: AiAssistantRequest, result: AiApplyResult): string {
    if (request.onRender) {
        try {
            return request.onRender(result) ?? result.rawOutput
        } catch (error) {
            console.warn('[shared-webview] generate onRender', error)
        }
    }
    return result.rawOutput
}

interface StartParams {
    session: unknown
    prompt?: unknown
    model: unknown
    conversationId?: unknown
    regenerateId?: unknown
    edited?: unknown
    images?: unknown
}

export function generateHandlers() {
    return {
        /** 弹窗的配置：标题、说明（输入提示）、示例、应用按钮文字、是否打开即生成 */
        'aiGenerate.init': ({session}: {session: unknown}) => {
            const {request} = requireGenerate(session)
            return {
                title: request.title || $L('AI 生成'),
                description: request.placeholder || '',
                examples: request.examples ?? [],
                applyText: request.applyButtonText || '',
                autoSubmit: !!request.autoSubmit,
            }
        },
        'aiGenerate.models': composeModels,
        /** 发起一轮（或重新生成最后一轮），返回 {id, conversationId, messageId}；要求可空（生成类留空直接生成） */
        'aiGenerate.start': async (params: StartParams) => {
            const entry = requireGenerate(params.session)
            const model = parseModel(params.model)
            if (!model) {
                invalidParams()
            }
            const prompt = String(params.prompt ?? '').trim()
            const text = prompt || emptyComposeText()
            const {request} = entry
            const session = String(params.session)
            const userId = useUserStore().userId
            return startCompose({
                owner: session,
                scope: COMPOSE_SCOPES[request.sessionKey]!,
                scopeRef: request.sessionRef ? String(request.sessionRef) : '',
                model: String(params.model),
                text,
                system: buildComposeSystem(request.onBeforeSend, prompt),
                conversationId: Number(params.conversationId) || 0,
                regenerateId: Number(params.regenerateId) || 0,
                edited: !!params.edited,
                images: composeImages(params.images),
                onUpdate: (id, {text: raw, process, status, error}) => {
                    const result: AiApplyResult = {rawOutput: raw, model: model.name, type: model.type, prompt}
                    entry.results.set(id, result)
                    const display = displayText(request, result)
                    shellEmit('aiGenerate.update', {session, id, status, process, blocks: display ? markdownBlocks(display, userId) : [], ...error ? {error} : {}})
                },
            })
        },
        'aiGenerate.cancel': async ({session, id}: {session: unknown, id: unknown}) => {
            await stopCompose(String(id), String(session))
            return true
        },
        /** 应用某一轮的结果：交给调用方 onApply，它失败（抛错或 reject）时这里也失败，原生弹窗留着；提示都由网页给（App 里轻提示、对话框本就是原生的） */
        'aiGenerate.apply': async ({session, id}: {session: unknown, id: unknown}) => {
            const {request, results} = requireGenerate(session)
            const result = results.get(String(id))
            if (!result?.rawOutput) {
                toast.warning($L('暂无可用内容'))
                throw new Error('No content')
            }
            if (await request.onApply?.(result) === false) {
                throw new Error('Apply rejected')
            }
            return true
        },
        /** 弹窗关了：停掉还在生成的，丢掉请求 */
        'aiGenerate.close': ({session}: {session: unknown}) => {
            stopComposes(String(session))
            sessions.delete(String(session))
            return true
        },
    }
}
