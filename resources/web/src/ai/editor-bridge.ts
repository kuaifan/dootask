/**
 * 活跃编辑器桥接：让 AI 页面操作（doo page）、浮窗 page_context 与审阅卡片可以：
 * - 响应式感知当前活跃编辑器的选区（selection）并附带在 page_context 上
 * - 读取当前打开编辑器的未保存草稿
 * - 在不覆盖磁盘的前提下把修改写回编辑器缓冲区（支持 review=true 进入原地红绿 Diff 审阅态）
 */
import {ref} from 'vue'

export type EditorEntityType = 'file' | 'report' | 'task'
export type DraftApplyMode = 'replace' | 'append' | 'replace_selection'

export interface EditorSelection {
    text: string
    html?: string
    /** 可选展示标签（如 Excel 选区 Sheet1!A1:D5） */
    label?: string
    range?: string
    sheet?: string
}

export interface ActiveEditorState {
    active: true
    entity_type: EditorEntityType
    entity_id: number
    file_type?: string
    readonly: boolean
    dirty: boolean
    selection?: EditorSelection
    draft_excerpt?: string
    /** 用户当前滚动视口内可见的编辑器正文摘录 */
    visible_excerpt?: string
    /** Office 编辑器后台桥接插件是否已就绪 */
    office_bridge_ready?: boolean
    /** Office 实时元信息（当前工作表/区域/幻灯片页码等） */
    office_meta?: Record<string, unknown>
}

export interface InactiveEditorState {
    active: false
}

export interface EditorDraftPayload {
    content: string
    mode?: DraftApplyMode
    /** 为 true 时在富文本编辑器中展示原地红绿 Diff 审阅态，或在 Word 中开启修订模式 */
    review?: boolean
    /** 审阅态中展示的修改说明 */
    reason?: string
}

export interface DraftApplyResult {
    applied: boolean
    dirty: boolean
    reviewing?: boolean
}

export interface ActiveEditorBridge {
    entityType: EditorEntityType
    entityId: () => number
    fileType?: () => string
    getState: () => Omit<ActiveEditorState, 'active' | 'entity_type' | 'entity_id' | 'file_type'>
    /** 异步拉取实时状态（如 OnlyOffice 后台桥接插件当前选区、活动表、幻灯片正文） */
    getLiveState?: () => Promise<Partial<Pick<ActiveEditorState, 'selection' | 'visible_excerpt' | 'office_bridge_ready' | 'office_meta'>> | null>
    applyDraft?: (payload: EditorDraftPayload) => DraftApplyResult | Promise<DraftApplyResult>
    /** 在活跃的 OnlyOffice 协同会话内执行结构化原地操作（美化样式、加批注、插图表、写单元格等） */
    execOfficeAction?: (cmd: string, params?: Record<string, unknown>) => Promise<Record<string, unknown>>
}

const MAX_DRAFT_EXCERPT = 12000
const MAX_VISIBLE_EXCERPT = 6000
const MAX_CONTEXT_SELECTION = 2000

/** 栈式登记：后打开的浮层/页面优先（例如弹窗覆盖在文件页之上） */
const stack: ActiveEditorBridge[] = []

/** 响应式修订号：编辑器注册/注销或选区变化时自增，供 pageContextOf 自动刷新 */
const bridgeRevision = ref(0)

/** 通用页面划选缓存（非 AI 浮窗内的 window.getSelection），切焦点到 AI 输入框时保留 */
interface PageSelectionCache {
    text: string
    chars: number
    routeKey: string
}

const documentSelection = ref<PageSelectionCache | null>(null)
let documentSelectionListening = false

function nodeInAiUi(node: Node | null): boolean {
    if (!node) {
        return false
    }
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement
    return !!el?.closest?.('[data-ai-assistant-ui]')
}

function currentRouteKey(): string {
    if (typeof window === 'undefined') {
        return ''
    }
    return `${window.location.pathname}${window.location.hash}`
}

function ensureDocumentSelectionListener(): void {
    if (documentSelectionListening || typeof document === 'undefined') {
        return
    }
    documentSelectionListening = true
    document.addEventListener('selectionchange', () => {
        if (nodeInAiUi(document.activeElement)) {
            return
        }
        const sel = window.getSelection()
        if (!sel || sel.rangeCount === 0) {
            if (documentSelection.value) {
                documentSelection.value = null
            }
            return
        }
        if (nodeInAiUi(sel.anchorNode) || nodeInAiUi(sel.focusNode)) {
            return
        }
        const raw = sel.toString().trim()
        if (!raw) {
            if (documentSelection.value) {
                documentSelection.value = null
            }
            return
        }
        const chars = raw.length
        const text = chars > MAX_CONTEXT_SELECTION ? raw.slice(0, MAX_CONTEXT_SELECTION) : raw
        const routeKey = currentRouteKey()
        if (documentSelection.value?.text !== text || documentSelection.value?.routeKey !== routeKey) {
            documentSelection.value = {text, chars, routeKey}
        }
    })
}

/** 响应式读取当前浏览器页面（非 AI 浮窗内）的划选文本，跨路由自动失效 */
export function activeDocumentSelection(): {text: string, chars: number} | null {
    ensureDocumentSelectionListener()
    const cached = documentSelection.value
    if (!cached || cached.routeKey !== currentRouteKey()) {
        return null
    }
    return {text: cached.text, chars: cached.chars}
}

/** 测试或切页时重置通用选区缓存 */
export function clearDocumentSelection(): void {
    documentSelection.value = null
}

export function notifyEditorSelectionChange(): void {
    bridgeRevision.value++
}

export function registerActiveEditor(bridge: ActiveEditorBridge): () => void {
    stack.push(bridge)
    bridgeRevision.value++
    return () => {
        const index = stack.lastIndexOf(bridge)
        if (index !== -1) {
            stack.splice(index, 1)
            bridgeRevision.value++
        }
    }
}

function currentBridge(entityType?: string, entityId?: number): ActiveEditorBridge | null {
    for (let i = stack.length - 1; i >= 0; i--) {
        const item = stack[i]!
        if (entityType && item.entityType !== entityType) {
            continue
        }
        if (entityId !== undefined && entityId > 0 && item.entityId() !== entityId) {
            continue
        }
        return item
    }
    return null
}

/** 响应式读取指定页面实体关联编辑器的当前选区（无选区返回 null） */
export function activeSelectionFor(entityType: string, entityId: number | string): {text: string, chars: number} | null {
    void bridgeRevision.value
    const numericId = Number(entityId)
    const bridge = currentBridge(entityType, Number.isInteger(numericId) && numericId > 0 ? numericId : undefined)
    if (!bridge) {
        return null
    }
    const raw = bridge.getState().selection?.text?.trim() ?? ''
    if (!raw) {
        return null
    }
    const chars = raw.length
    const text = chars > MAX_CONTEXT_SELECTION ? raw.slice(0, MAX_CONTEXT_SELECTION) : raw
    return {text, chars}
}

function buildEditorState(
    bridge: ActiveEditorBridge,
    state: Omit<ActiveEditorState, 'active' | 'entity_type' | 'entity_id' | 'file_type'>,
): ActiveEditorState {
    const excerpt = state.draft_excerpt && state.draft_excerpt.length > MAX_DRAFT_EXCERPT
        ? state.draft_excerpt.slice(0, MAX_DRAFT_EXCERPT)
        : state.draft_excerpt
    const visible = state.visible_excerpt && state.visible_excerpt.length > MAX_VISIBLE_EXCERPT
        ? state.visible_excerpt.slice(0, MAX_VISIBLE_EXCERPT)
        : state.visible_excerpt
    return {
        active: true,
        entity_type: bridge.entityType,
        entity_id: bridge.entityId(),
        ...bridge.fileType ? {file_type: bridge.fileType()} : {},
        readonly: state.readonly,
        dirty: state.dirty,
        ...state.selection?.text ? {selection: state.selection} : {},
        ...excerpt ? {draft_excerpt: excerpt} : {},
        ...visible ? {visible_excerpt: visible} : {},
        ...state.office_bridge_ready !== undefined ? {office_bridge_ready: state.office_bridge_ready} : {},
        ...state.office_meta ? {office_meta: state.office_meta} : {},
    }
}

/** 读取当前活跃编辑器状态（未打开编辑器时返回 {active: false}） */
export function getActiveEditorState(params: {entity_type?: string, entity_id?: number} = {}): ActiveEditorState | InactiveEditorState {
    const bridge = currentBridge(params.entity_type, params.entity_id)
    if (!bridge) {
        return {active: false}
    }
    return buildEditorState(bridge, bridge.getState())
}

/** 异步读取当前活跃编辑器状态（支持向 OnlyOffice 插件拉取实时选区与活动表/幻灯片正文） */
export async function getActiveEditorStateAsync(params: {entity_type?: string, entity_id?: number} = {}): Promise<ActiveEditorState | InactiveEditorState> {
    const bridge = currentBridge(params.entity_type, params.entity_id)
    if (!bridge) {
        return {active: false}
    }
    const base = bridge.getState()
    if (!bridge.getLiveState) {
        return buildEditorState(bridge, base)
    }
    const live = await bridge.getLiveState()
    if (!live) {
        return buildEditorState(bridge, base)
    }
    return buildEditorState(bridge, {
        ...base,
        ...live.selection !== undefined ? {selection: live.selection} : {},
        ...live.visible_excerpt !== undefined ? {visible_excerpt: live.visible_excerpt} : {},
        ...live.office_bridge_ready !== undefined ? {office_bridge_ready: live.office_bridge_ready} : {},
        ...live.office_meta !== undefined ? {office_meta: live.office_meta} : {},
    })
}

/** 将 AI 生成内容应用到活跃编辑器缓冲区（同步版本，供单测和本地同步编辑器使用） */
export function applyActiveEditorDraft(params: {
    entity_type?: string
    entity_id?: number
    content: string
    mode?: DraftApplyMode
    review?: boolean
    reason?: string
}): DraftApplyResult & {entity_type: EditorEntityType, entity_id: number} {
    const bridge = currentBridge(params.entity_type, params.entity_id)
    if (!bridge) {
        throw new Error('当前没有匹配的活动编辑器')
    }
    if (!bridge.applyDraft) {
        throw new Error('当前编辑器不支持直接写入草稿')
    }
    const result = bridge.applyDraft({
        content: params.content,
        mode: params.mode ?? 'replace',
        review: params.review,
        reason: params.reason,
    })
    if (result instanceof Promise) {
        throw new Error('当前编辑器需要异步写入，请使用 applyActiveEditorDraftAsync')
    }
    return {
        ...result,
        entity_type: bridge.entityType,
        entity_id: bridge.entityId(),
    }
}

/** 将 AI 生成内容应用到活跃编辑器缓冲区（支持异步编辑器如 OnlyOffice） */
export async function applyActiveEditorDraftAsync(params: {
    entity_type?: string
    entity_id?: number
    content: string
    mode?: DraftApplyMode
    review?: boolean
    reason?: string
}): Promise<DraftApplyResult & {entity_type: EditorEntityType, entity_id: number}> {
    const bridge = currentBridge(params.entity_type, params.entity_id)
    if (!bridge) {
        throw new Error('当前没有匹配的活动编辑器')
    }
    if (!bridge.applyDraft) {
        throw new Error('当前编辑器不支持直接写入草稿')
    }
    const result = await bridge.applyDraft({
        content: params.content,
        mode: params.mode ?? 'replace',
        review: params.review,
        reason: params.reason,
    })
    return {
        ...result,
        entity_type: bridge.entityType,
        entity_id: bridge.entityId(),
    }
}

/** 在当前活跃的 OnlyOffice 编辑器内执行结构化原地操作（美化、插图表、加批注、写单元格等） */
export async function execActiveOfficeAction(params: {
    entity_id?: number
    cmd: string
    params?: Record<string, unknown>
}): Promise<Record<string, unknown> & {entity_type: EditorEntityType, entity_id: number, cmd: string}> {
    const bridge = currentBridge('file', params.entity_id)
    if (!bridge) {
        throw new Error('当前没有打开的 Office 文件编辑器')
    }
    if (!bridge.execOfficeAction) {
        throw new Error('当前文件编辑器不支持 Office 原地操作')
    }
    const result = await bridge.execOfficeAction(params.cmd, params.params ?? {})
    return {
        ...result,
        cmd: params.cmd,
        entity_type: bridge.entityType,
        entity_id: bridge.entityId(),
    }
}
