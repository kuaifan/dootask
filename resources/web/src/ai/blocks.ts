/**
 * 一轮回复的块时间线：把 parts 按发生顺序整理成可渲染的块
 * - process：连续的思考与工具收进一个执行过程组（外层折叠），组内每项一行
 * - tool：带确认的工具单独成行，确认面板挂在行下，不收进组里
 * - step / card / text / confirm：各自独立成块，同时断开执行过程组
 */
import type {AiPart, CardPart, ConfirmPart, StepPart, TextPart, ToolPart} from './protocol'

/** 不单独显示的工具：计划由计划块表达，卡片由卡片块表达 */
const HIDDEN_TOOLS = ['show_card', 'write_todos']

export type ToolState = 'confirming' | 'running' | 'error' | 'skipped' | 'done'

export interface ReasoningItem {
    kind: 'reasoning'
    key: string
    part: TextPart
    live: boolean
    summary: string
}

export interface ToolItem {
    kind: 'tool'
    key: string
    part: ToolPart
    confirm: ConfirmPart | null
    summary: string
}

export type ProcessItem = ReasoningItem | ToolItem

export interface PlanItem {
    content: string
    status: 'completed' | 'in_progress' | 'pending' | string
}

export type AiBlock
    = | {type: 'process', key: string, items: ProcessItem[], live: boolean, toolCount: number, failedCount: number, startedAt: number}
        | {type: 'tool', key: string, item: ToolItem & {confirm: ConfirmPart}}
        | {type: 'step', key: string, items: PlanItem[], completed: number, finished: boolean}
        | {type: 'confirm', key: string, part: ConfirmPart}
        | {type: 'card', key: string, part: CardPart}
        | {type: 'text', key: string, text: string, live: boolean}

type ProcessBlock = Extract<AiBlock, {type: 'process'}>

/**
 * @param live 是否仍在生成
 * @param displayText 不为 null 时用它替换全部正文（生成类的 onRender）
 */
export function buildBlocks(parts: readonly AiPart[], live = false, displayText: string | null = null): AiBlock[] {
    const blocks: AiBlock[] = []
    const lastIndex = parts.length - 1
    const confirms = new Map<string, ConfirmPart>()
    const toolIds = new Set<string>()
    for (const part of parts) {
        if (part.type === 'confirm' && part.id) {
            confirms.set(part.id, part)
        } else if (part.type === 'tool' && !HIDDEN_TOOLS.includes(part.name)) {
            toolIds.add(part.id)
        }
    }
    let textInserted = false

    const pushProcessItem = (item: ProcessItem) => {
        const prev = blocks.at(-1)
        if (prev?.type === 'process') {
            prev.items.push(item)
        } else {
            blocks.push({type: 'process', key: `process:${item.key}`, items: [item], live: false, toolCount: 0, failedCount: 0, startedAt: 0})
        }
    }

    parts.forEach((part, index) => {
        const key = `${part.type}:${'id' in part && part.id ? part.id : index}`
        switch (part.type) {
            case 'reasoning': {
                const text = part.text.trim()
                if (!text) {
                    break
                }
                // 新数据按 ended_at 判断是否结束；旧数据只能看是否为最后一块
                const itemLive = live && (part.started_at ? !part.ended_at : index === lastIndex)
                const lines = text.split('\n').map(line => line.trim()).filter(Boolean)
                pushProcessItem({kind: 'reasoning', key, part, live: itemLive, summary: (itemLive ? lines.at(-1) : lines[0]) ?? ''})
                break
            }
            case 'tool': {
                if (HIDDEN_TOOLS.includes(part.name)) {
                    break
                }
                const confirm = confirms.get(part.id) ?? null
                const item: ToolItem = {kind: 'tool', key: part.id || key, part, confirm, summary: toolSummary(part.args)}
                if (confirm) {
                    blocks.push({type: 'tool', key, item: {...item, confirm}})
                } else {
                    pushProcessItem(item)
                }
                break
            }
            case 'text':
                if (displayText !== null) {
                    if (!textInserted) {
                        textInserted = true
                        blocks.push({type: 'text', key, text: displayText, live: false})
                    }
                } else if (part.text) {
                    blocks.push({type: 'text', key, text: part.text, live: live && index === lastIndex})
                }
                break
            case 'step': {
                const items = planItems(part)
                if (items.length > 0) {
                    const completed = items.filter(item => item.status === 'completed').length
                    blocks.push({type: 'step', key, items, completed, finished: completed === items.length})
                }
                break
            }
            case 'confirm':
                // 找不到对应工具行的确认（旧数据）
                if (!toolIds.has(part.id)) {
                    blocks.push({type: 'confirm', key, part})
                }
                break
            case 'card':
                blocks.push({type: 'card', key, part})
                break
        }
    })
    if (displayText && !textInserted) {
        blocks.push({type: 'text', key: 'text:display', text: displayText, live: false})
    }

    // 执行过程组：生成中且是最后一块时为进行中（默认展开），之后默认收起
    const last = blocks.at(-1)
    for (const block of blocks) {
        if (block.type === 'process') {
            fillProcess(block, live && block === last, live)
        }
    }
    return blocks
}

function fillProcess(block: ProcessBlock, blockLive: boolean, live: boolean) {
    const tools = block.items.filter((item): item is ToolItem => item.kind === 'tool')
    block.live = blockLive
    block.toolCount = tools.length
    block.failedCount = tools.filter(item => toolState(item.part, null, live) === 'error').length
    block.startedAt = block.items.map(item => item.part.started_at ?? 0).find(Boolean) ?? 0
}

function planItems(part: StepPart): PlanItem[] {
    return part.items.filter((item): item is PlanItem => !!item && typeof item === 'object' && typeof (item as PlanItem).content === 'string')
}

/** 工具行状态：待确认 / 执行中 / 失败 / 已取消或过期 / 完成（不在生成中还停在执行中的算失败） */
export function toolState(tool: ToolPart, confirm: ConfirmPart | null, live: boolean): ToolState {
    if (confirm?.status === 'pending') {
        return 'confirming'
    }
    if (confirm && (confirm.status === 'rejected' || confirm.status === 'expired')) {
        return 'skipped'
    }
    if (tool.status === 'running') {
        return live ? 'running' : 'error'
    }
    return tool.status === 'error' ? 'error' : 'done'
}

function parseArgs(args: string): unknown {
    try {
        return JSON.parse(args)
    } catch {
        return undefined
    }
}

function dooCommand(data: unknown): string | null {
    const args = data && typeof data === 'object' ? (data as {args?: unknown}).args : undefined
    return Array.isArray(args) ? `doo ${args.join(' ')}` : null
}

/** 工具参数：doo 命令拼成命令行，其余为格式化的 JSON（解析不了原样返回） */
export function formatToolArgs(args: string): string {
    if (!args) {
        return ''
    }
    const data = parseArgs(args)
    if (data === undefined) {
        return args
    }
    return dooCommand(data) ?? JSON.stringify(data, null, 2)
}

/** 工具行的单行描述：doo 命令行，或参数里的第一个文本值（搜索词、文件名等） */
export function toolSummary(args: string): string {
    if (!args) {
        return ''
    }
    const data = parseArgs(args)
    if (data === undefined) {
        return args
    }
    const command = dooCommand(data)
    if (command) {
        return command
    }
    if (data && typeof data === 'object') {
        const value = Object.values(data).find(item => typeof item === 'string' && item.trim())
        if (typeof value === 'string') {
            return value.trim()
        }
    }
    return ''
}

/** 已用时长：23s / 1m 23s / 1h 2m 3s */
export function formatElapsed(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000))
    const h = Math.floor(total / 3600)
    const m = Math.floor((total % 3600) / 60)
    const s = total % 60
    if (h > 0) {
        return `${h}h ${m}m ${s}s`
    }
    return m > 0 ? `${m}m ${s}s` : `${s}s`
}

/** 确认项的对象清单（最多 10 个）：字符串原样，对象取名称 + #ID */
export function confirmTargets(confirm: ConfirmPart): string[] {
    if (!Array.isArray(confirm.targets)) {
        return []
    }
    return confirm.targets.slice(0, 10).map(target => {
        if (typeof target === 'string') {
            return target
        }
        const item = (target && typeof target === 'object' ? target : {}) as {name?: unknown, title?: unknown, id?: unknown}
        const name = String(item.name || item.title || '')
        const id = item.id ? `#${String(item.id)}` : ''
        return [name, id].filter(Boolean).join(' ') || JSON.stringify(target)
    })
}
