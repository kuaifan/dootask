/**
 * App 原生页的 AI 生成（会话输入区 ai.compose、新建任务 taskAdd.ai 共用）：可选模型、发起生成、停止
 * - 打开弹窗后第一次生成新建一个生成类会话（kind=compose），带上 conversationId 接着追问；regenerateId 为要重新生成的回复
 * - 补充设定由调用方组好（system），每轮都按当时的内容重新组
 * - 图片由原生先经 compose.upload 逐张上传，发送时带服务端路径；重新生成时 edited 为改了那轮的要求（图片保留）
 * - 内容按事件流合并后回调，另带执行过程组（思考、工具调用，同网页生成时显示的过程）；owner 为发起方的标识（如会话 session），只能停止自己发起的
 */
import {post} from '@/api/client'
import {useAiModelStore} from '@/ai/models'
import {partsText, type AiPart} from '@/ai/protocol'
import {MAX_IMAGES} from '@/ai/images'
import {watchRun} from '@/ai/run-watcher'
import {languageName} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {processBlocks, type NativeProcess} from './ai-process'

export type ComposeStatus = 'running' | 'done' | 'error' | 'cancelled'

export interface ComposeUpdate {
    text: string
    /** 执行过程组（没有思考、工具调用时为空） */
    process: NativeProcess[]
    status: ComposeStatus
    error?: string
}

interface ComposeRequest {
    owner: string
    /** 服务端的嵌入式用途：message、task 等 */
    scope: string
    scopeRef: string
    /** 模型 id：类型:名称 */
    model: string
    text: string
    system: string
    /** 接着哪个会话追问（不给为新会话） */
    conversationId?: number
    /** 重新生成哪条回复（同网页「重新生成」：截掉它及之后的消息再生成） */
    regenerateId?: number
    /** 重新生成时改了那轮的要求 */
    edited?: boolean
    /** 这轮带的图片（compose.upload 返回的路径） */
    images?: string[]
    onUpdate: (id: string, update: ComposeUpdate) => void
}

// 最快多久回调一次（原生页盖着时 WebView 不绘制，不能按帧合并）
const LIVE_INTERVAL = 100

interface ComposeEntry {
    owner: string
    messageId: number
    watcher: {close: () => void} | null
    /** 目前生成到的内容 */
    text: string
    parts: AiPart[]
    /** 上次推送的过程组（序列化），没变就不重复推 */
    processKey: string
    onUpdate: (update: ComposeUpdate) => void
}

/** 发起后返回：生成 id（停止、推送用）、所在会话（追问时带上）、回复的消息 id（重新生成时带上） */
export interface ComposeStarted {
    id: string
    conversationId: number
    messageId: number
}

const composes = new Map<string, ComposeEntry>()
let composeSeq = 0

/** 可选模型（与网页 AI 助手共用模型列表与上次的选择） */
export async function composeModels() {
    const models = useAiModelStore()
    await models.load()
    return {
        groups: models.groups.map(group => ({label: group.label, options: group.options.map(option => ({id: option.id, label: option.label || option.value}))})),
        current: models.selectedId,
    }
}

/** 模型 id 拆成类型与名称，不合法时为 null */
export function parseModel(model: unknown): {type: string, name: string} | null {
    const [type, ...rest] = String(model ?? '').split(':')
    return type && rest.length > 0 ? {type, name: rest.join(':')} : null
}

/** 发起生成（或重新生成）；model 须先经 parseModel 校验 */
export async function startCompose({owner, scope, scopeRef, model, text, system, conversationId, regenerateId, edited, images, onUpdate}: ComposeRequest): Promise<ComposeStarted> {
    const parsed = parseModel(model)!
    useAiModelStore().select(model)
    const common = {model_type: parsed.type, model_name: parsed.name, system, locale: languageName}
    type Sent = {conversation?: {id: number}, message?: {id: number, parts?: AiPart[]}, run?: {events_url?: string} | null}
    const sendData = {
        ...common, kind: 'compose', scope, scope_ref: scopeRef, text,
        ...conversationId ? {conversation_id: conversationId} : {},
        ...images?.length ? {images} : {},
    }
    const {data} = regenerateId
        ? await post<Sent>('assistant/regenerate', {...common, message_id: regenerateId, ...edited ? {text} : {}})
        : await post<Sent>('assistant/send', sendData)
    const id = `compose-${++composeSeq}`
    const started: ComposeStarted = {id, conversationId: data.conversation?.id ?? conversationId ?? 0, messageId: data.message?.id ?? 0}
    const emit = (update: ComposeUpdate) => onUpdate(id, update)
    const eventsUrl = data.run?.events_url
    if (!eventsUrl) {
        const parts = data.message?.parts ?? []
        setTimeout(() => emit({text: partsText(parts), process: processBlocks(parts, false), status: 'done'}), 0)
        return started
    }
    const entry: ComposeEntry = {owner, messageId: started.messageId, watcher: null, text: '', parts: [], processKey: '[]', onUpdate: emit}
    composes.set(id, entry)
    entry.watcher = watchRun({
        url: apiUrl(`../${eventsUrl.replace(/^\//, '')}`),
        interval: LIVE_INTERVAL,
        onParts: parts => {
            entry.parts = parts
            const next = partsText(parts)
            const process = processBlocks(parts, true)
            const processKey = JSON.stringify(process)
            if (next !== entry.text || processKey !== entry.processKey) {
                entry.text = next
                entry.processKey = processKey
                emit({text: next, process, status: 'running'})
            }
        },
        onDone: result => {
            composes.delete(id)
            const status = result.outcome === 'success' ? 'done' : result.outcome === 'cancelled' ? 'cancelled' : 'error'
            emit({text: entry.text, process: processBlocks(entry.parts, false), status, ...status === 'error' && result.error ? {error: String(result.error)} : {}})
        },
    })
    return started
}

/** 停止生成（不是 owner 发起的忽略）：事件流不再往下读，以已生成的内容回调 cancelled */
export async function stopCompose(id: string, owner: string): Promise<void> {
    const entry = composes.get(id)
    if (!entry || entry.owner !== owner) {
        return
    }
    composes.delete(id)
    entry.watcher?.close()
    entry.onUpdate({text: entry.text, process: processBlocks(entry.parts, false), status: 'cancelled'})
    if (entry.messageId) {
        await post('assistant/cancel', {message_id: entry.messageId}).catch(error => console.warn('[shared-webview] compose cancel', error))
    }
}

/** 停止 owner 发起的全部生成 */
export function stopComposes(owner: string): void {
    composes.forEach((entry, id) => entry.owner === owner && void stopCompose(id, owner))
}

/** 规整原生传来的图片路径（compose.upload 返回的） */
export function composeImages(images: unknown): string[] {
    return Array.isArray(images) ? images.filter((path): path is string => typeof path === 'string' && !!path).slice(0, MAX_IMAGES) : []
}

/** 生成用到的通用协议方法：compose.upload 上传一张图片（带前缀的 base64，原生已压缩），返回 {path, url} */
export function composeHandlers() {
    return {
        'compose.upload': async ({image}: {image: unknown}) => {
            const {data} = await post<{path: string, url: string}>('assistant/upload', {image64: String(image ?? '')})
            return {path: data.path, url: data.url}
        },
    }
}
