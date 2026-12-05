/**
 * AI 页面操作：后端经 assistant/operation/dispatch 向发起请求的连接（fd）推 WS operation，执行后回 operationResult
 * - get_page_context：页面信息、可做的业务操作、元素列表和 ARIA 快照（可按关键词过滤、分页，关键词没命中时按向量匹配）
 * - execute_action：业务操作（见 actions.ts）
 * - execute_element_action：按 ref（e1 / @e1 / ref=e1）或 CSS 选择器找元素再操作（见 input.ts）
 * - 每个窗口各自的连接各自处理（子窗口里发起的助手请求推给子窗口）
 * - 上次采集在微应用 iframe 里时，元素操作前比对 frameKey，用户切了应用 / 重开 / 刷新过就拒绝，免得点错
 * - App 的 AI 助手从应用页打开期间，用户眼前是原生应用页：只回应用是哪个，不给主页面的信息和业务操作，元素操作直接拒绝
 */
import {post} from '@/api/client'
import {appPageConfig} from '@/microapp/host'
import {onSocket, sendSocket} from '@/realtime/socket'
import {
    applyActiveEditorDraftAsync, execActiveOfficeAction, getActiveEditorStateAsync, type DraftApplyMode,
} from '../editor-bridge'
import {executeAction} from './actions'
import {
    basePageContext, collectElements, nativeAppPage, refMapOf, resolveActiveContext, UNREACHABLE_TEXT,
    type ActiveContext, type ElementInfo, type OperationScope, type PageContext,
} from './context'
import {performInput} from './input'
import {extractDocumentSelection, extractVisibleContent} from './visible-content'

interface OperationRequest {
    requestId: string
    action: string
    payload?: Record<string, unknown>
}

declare module '@/realtime/socket' {
    interface SocketMessages {
        operation: {data?: OperationRequest}
    }
}

const VECTOR_POOL = 200
const VECTOR_TOP_K = 10

/** 上次采集的 ref → 元素和所在上下文 */
let refElements = new Map<string, Element>()
let lastContext: ActiveContext | null = null

/** 关键词没命中时，把有名称的元素交给后端按语义匹配，返回命中的元素（按相关度） */
async function matchByVector(query: string, elements: ElementInfo[]): Promise<ElementInfo[]> {
    const named = elements.filter(info => info.name?.trim()).map(info => ({ref: info.ref, name: info.name}))
    if (named.length === 0) {
        return []
    }
    try {
        const {data} = await post<{matches?: {element: {ref: string}}[]}>('assistant/match_elements', {query, elements: named, top_k: VECTOR_TOP_K})
        const order = (data.matches ?? []).map(match => match.element.ref)
        return elements.filter(info => order.includes(info.ref)).sort((a, b) => order.indexOf(a.ref) - order.indexOf(b.ref))
    } catch (error) {
        console.warn('[pageOperation] match_elements', error)
        return []
    }
}

async function getPageContext(payload: Record<string, unknown>): Promise<PageContext> {
    const offset = Number(payload.offset) || 0
    const query = typeof payload.query === 'string' ? payload.query : ''
    const container = typeof payload.container === 'string' && payload.container ? payload.container : undefined
    const active = resolveActiveContext((payload.scope as OperationScope | undefined) ?? 'auto')

    if (!active.doc) {
        const reason = active.reason ?? 'not_ready'
        const context = reason === 'native_page' ? nativePageContext(active.appName ?? '', offset) : basePageContext(document, offset)
        context.frame = {scope: 'app', app_name: active.appName, operable: false, reachable: false, reason}
        context.hint = reason === 'native_page'
            ? `${UNREACHABLE_TEXT[reason]}。请改用数据命令完成。`
            : `${UNREACHABLE_TEXT[reason]}。可改用主界面（scope=main）操作，或改用数据命令完成。`
        refElements = new Map()
        lastContext = null
        return context
    }

    const context = basePageContext(active.doc, offset)
    context.frame = {scope: active.scope, app_name: active.appName, operable: true}
    lastContext = active
    if (payload.include_visible_text !== false) {
        const visible = extractVisibleContent(active.doc, {
            maxChars: Number(payload.max_visible_chars) || undefined,
        })
        if (visible.text) {
            context.visible_text = visible.text
            if (visible.truncated) {
                context.visible_text_truncated = true
            }
        }
    }
    const pageSel = extractDocumentSelection(active.doc)
    if (pageSel) {
        context.selection = pageSel
    }
    if (payload.include_elements === false) {
        refElements = new Map()
        return context
    }

    const collected = collectElements(active.doc, {maxElements: Number(payload.max_elements) || 100, offset, container, query})
    Object.assign(context, {
        elements: collected.elements,
        element_count: collected.elements.length,
        total_count: collected.totalCount,
        has_more: collected.hasMore,
        ref_map: refMapOf(collected.elements),
        snapshot: collected.snapshot,
    })
    refElements = collected.refElements
    if (query) {
        context.query = query
        context.keyword_matched = collected.keywordMatched
    }

    if (query && !collected.keywordMatched) {
        const pool = collectElements(active.doc, {maxElements: VECTOR_POOL, offset: 0, container})
        const matches = await matchByVector(query, pool.elements)
        if (matches.length > 0) {
            Object.assign(context, {
                elements: matches,
                element_count: matches.length,
                total_count: matches.length,
                has_more: false,
                ref_map: refMapOf(matches),
                vector_matched: true,
            })
            refElements = pool.refElements
        }
    }
    return context
}

/** App 原生应用页（name 为应用入口）：主页面压在下面，不给它的地址、标题和业务操作 */
function nativePageContext(name: string, offset: number): PageContext {
    const config = appPageConfig(name)
    return {
        ...basePageContext(document, offset),
        page_type: 'micro_app',
        page_url: config?.url ?? '',
        page_title: config?.title ?? name,
        available_actions: [],
    }
}

/** 元素操作的文档：上次采集在 iframe 里时确认还是同一个 iframe */
function operationDocument(): Document {
    if (nativeAppPage()) {
        throw new Error(UNREACHABLE_TEXT.native_page)
    }
    if (!lastContext || lastContext.frameKey === 'main') {
        return document
    }
    const now = resolveActiveContext(lastContext.scope)
    if (now.frameKey !== lastContext.frameKey || !now.doc) {
        throw new Error('页面上下文已变更（用户切换了应用或刷新了页面），请重新获取页面上下文后再操作')
    }
    return now.doc
}

/** ref（e1 / @e1 / ref=e1）从上次采集里取，DOM 已经变了返回 null；其他按 CSS 选择器找 */
export function findElement(identifier: string, doc: Document, refs: Map<string, Element>): Element | null {
    const ref = identifier.replace(/^(@|ref=)/, '')
    if (/^e\d+$/.test(ref) && refs.has(ref)) {
        const el = refs.get(ref)!
        return el.isConnected ? el : null
    }
    try {
        return doc.querySelector(identifier)
    } catch {
        return null
    }
}

async function executeElementAction(payload: Record<string, unknown>) {
    const uid = typeof payload.element_uid === 'string' ? payload.element_uid : ''
    const action = typeof payload.action === 'string' ? payload.action : ''
    if (!uid || !action) {
        throw new Error('缺少必要参数')
    }
    const element = findElement(uid, operationDocument(), refElements)
    if (!element) {
        throw new Error(`element_not_found: 找不到元素 ${uid}（可能页面已变更，请重新获取页面上下文）`)
    }
    return {element: uid, ...await performInput(element, action, payload.value)}
}

function handleRequest(action: string, payload: Record<string, unknown>): Promise<unknown> {
    switch (action) {
        case 'get_page_context':
            return getPageContext(payload)
        case 'execute_action':
            if (typeof payload.name !== 'string' || !payload.name) {
                throw new Error('缺少操作名称')
            }
            return executeAction(payload.name, (payload.params ?? {}) as Record<string, unknown>)
        case 'execute_element_action':
            return executeElementAction(payload)
        case 'get_editor_state':
            return getActiveEditorStateAsync({
                entity_type: typeof payload.entity_type === 'string' ? payload.entity_type : undefined,
                entity_id: Number(payload.entity_id) || undefined,
            })
        case 'apply_editor_draft':
            if (typeof payload.content !== 'string') {
                throw new Error('缺少 content 参数')
            }
            return applyActiveEditorDraftAsync({
                entity_type: typeof payload.entity_type === 'string' ? payload.entity_type : undefined,
                entity_id: Number(payload.entity_id) || undefined,
                content: payload.content,
                mode: (typeof payload.mode === 'string' ? payload.mode : 'replace') as DraftApplyMode,
                review: typeof payload.review === 'boolean' ? payload.review : undefined,
                reason: typeof payload.reason === 'string' ? payload.reason : undefined,
            })
        case 'exec_office_action':
            if (typeof payload.cmd !== 'string' || !payload.cmd.trim()) {
                throw new Error('缺少 cmd 参数')
            }
            return execActiveOfficeAction({
                entity_id: Number(payload.entity_id) || undefined,
                cmd: payload.cmd.trim(),
                params: payload.params && typeof payload.params === 'object' ? payload.params as Record<string, unknown> : {},
            })
        default:
            throw new Error(`未知的操作类型: ${action}`)
    }
}

const operationListeners = new Set<() => void>()

/** 收到页面操作请求时（执行前）回调，返回取消函数；给 AI 浮窗判断之后打开的弹层是谁打开的 */
export function onOperation(listener: () => void): () => void {
    operationListeners.add(listener)
    return () => operationListeners.delete(listener)
}

onSocket('operation', async ({data}) => {
    if (!data?.requestId || !data.action) {
        return
    }
    const {requestId, action, payload = {}} = data
    operationListeners.forEach(listener => listener())
    try {
        const result = await handleRequest(action, payload)
        sendSocket('operationResult', {requestId, success: true, result})
    } catch (error) {
        // 失败也要回包，后端才能立刻结束等待
        sendSocket('operationResult', {requestId, success: false, error: error instanceof Error && error.message ? error.message : '操作执行失败'})
    }
})
