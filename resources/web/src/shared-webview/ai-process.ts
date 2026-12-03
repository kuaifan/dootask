/**
 * AI 执行过程（思考、工具调用）转成原生的过程组：会话里的 AI 回复、原生 AI 生成（ai-compose）共用
 * - 工具参数、结果过长时截断，避免一次推送过大
 */
import {buildBlocks, formatToolArgs, toolState, type AiBlock, type ProcessItem} from '@/ai/blocks'
import type {AiPart} from '@/ai/protocol'

const DETAIL_LIMIT = 4000

export interface NativeRow {
    key: string
    kind: 'reasoning' | 'tool'
    state: ReturnType<typeof toolState>
    name: string
    summary: string
    detail?: string
    result?: string
}

export interface NativeProcess {
    t: 'process'
    key: string
    live: boolean
    toolCount: number
    failedCount: number
    startedAt: number
    items: NativeRow[]
}

function clip(text: string): string {
    return text.length > DETAIL_LIMIT ? `${text.slice(0, DETAIL_LIMIT)}…` : text
}

export function nativeRow(item: ProcessItem, running: boolean): NativeRow {
    if (item.kind === 'reasoning') {
        return {key: item.key, kind: 'reasoning', state: item.live ? 'running' : 'done', name: '', summary: item.summary, detail: clip(item.part.text ?? '')}
    }
    const row: NativeRow = {
        key: item.key,
        kind: 'tool',
        state: toolState(item.part, item.confirm, running),
        name: item.part.title || item.part.name || '',
        summary: item.summary,
    }
    if (item.part.args) {
        row.detail = clip(formatToolArgs(item.part.args))
    }
    if (item.part.result) {
        row.result = clip(typeof item.part.result === 'string' ? item.part.result : JSON.stringify(item.part.result, null, 2))
    }
    return row
}

export function nativeProcess(block: Extract<AiBlock, {type: 'process'}>, running: boolean): NativeProcess {
    return {
        t: 'process',
        key: block.key,
        live: block.live,
        toolCount: block.toolCount,
        failedCount: block.failedCount,
        startedAt: block.startedAt || 0,
        items: block.items.map(item => nativeRow(item, running)),
    }
}

/** 只取执行过程组（生成类回复的正文由调用方另行解析） */
export function processBlocks(parts: readonly AiPart[], running: boolean): NativeProcess[] {
    return buildBlocks(parts, running).flatMap(block => block.type === 'process' ? [nativeProcess(block, running)] : [])
}
