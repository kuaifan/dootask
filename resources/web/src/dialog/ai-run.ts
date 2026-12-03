/**
 * 会话里机器人的 AI 回复（msg.ai）
 * - 进行中、正文仍是占位"..."（没出字就停止）、或保存了正文片段时按片段时间线显示（AiRunContent.vue），否则按 msg.text 显示
 * - 早期没有正文片段的 Markdown 回复：结果卡片按 fallback 在正文里找到原位替换，找不到的放末尾
 */
import type {AiPart, CardPart} from '@/ai/protocol'
import {$L} from '@/i18n'
import type {DialogMessage} from './types'

/** 运行状态：queued / running / waiting_confirm 为进行中，结束为 done / error / cancelled */
export interface DialogAiProactive {
    key: string
    trigger_id: number
    run_id: number
    title?: string
}

export interface DialogAiRun {
    status: string
    /** 发起人（只有发起人能确认、停止、操作卡片、重新生成） */
    initiator?: number
    /** 项目职责发到项目群的消息：卡片项目成员都能操作 */
    project_id?: number
    /** 回答的提问消息 */
    ask?: number
    /** 到点主动发的消息（没有提问，不能重新生成）；title 为自定义项的名称 */
    proactive?: DialogAiProactive
    parts?: AiPart[]
    error?: string
    /** 发起人今天还能找这个员工几次（有上限且快用完时才有） */
    quota_left?: number
}

const ACTIVE = ['queued', 'running', 'waiting_confirm']

export function isAiRunActive(status: string | undefined): boolean {
    return !!status && ACTIVE.includes(status)
}

/**
 * 运行出错的说明：服务端存中文原文（插件给的原因也原样存），显示时按当前语言翻译；没有原因时为"运行失败"
 */
export function aiErrorText(error: string | null | undefined): string {
    return error ? $L(error) : $L('运行失败')
}

export function messageAi(message: DialogMessage): DialogAiRun | null {
    const ai = message.msg?.ai
    return ai && typeof ai === 'object' ? ai as DialogAiRun : null
}

/**
 * 分段的最后一轮：列表里最后一条已发出的消息是我发起、已结束的 AI 回复时为 {ask, reply}，否则 null
 * （AI 员工私聊里只有这一轮能重新生成、改问题再问；列表就是当前分段的消息）
 */
export function lastAiTurn(rows: readonly DialogMessage[], userId: number): {ask: DialogMessage | null, reply: DialogMessage} | null {
    const reply = rows.findLast(row => !!row.created_at)
    const ai = reply ? messageAi(reply) : null
    if (!reply || !ai || ai.proactive || ai.initiator !== userId || isAiRunActive(ai.status)) {
        return null
    }
    const ask = rows.find(row => row.id === ai.ask && row.userid === userId) ?? null
    return {ask, reply}
}

/** 提问消息的文字（改问题时填进输入框；图片不算） */
export function questionText(message: DialogMessage): string {
    const html = typeof message.msg?.text === 'string' ? message.msg.text : ''
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const blocks = [...doc.body.children]
    const lines = blocks.length > 0 ? blocks.map(block => block.textContent ?? '') : [doc.body.textContent ?? '']
    return lines.filter(line => !/^\[:IMAGE:[^\]]*\]$/.test(line.trim())).join('\n').trim()
}

/** 按片段时间线显示 */
export function isAiRendered(message: DialogMessage): boolean {
    const ai = messageAi(message)
    if (!ai) {
        return false
    }
    return isAiRunActive(ai.status) || message.msg?.text === '...' || (ai.parts ?? []).some(part => part.type === 'text')
}

export type MarkdownSegment
    = | {type: 'text', text: string}
        | {type: 'card', part: CardPart}

/** Markdown 正文与结果卡片穿插 */
export function markdownSegments(text: string, parts: readonly AiPart[] = []): MarkdownSegment[] {
    const segments: MarkdownSegment[] = []
    const tails: MarkdownSegment[] = []
    let rest = text
    for (const part of parts) {
        if (part.type !== 'card') {
            continue
        }
        const fallback = typeof part.fallback === 'string' ? part.fallback : ''
        const index = fallback ? rest.indexOf(fallback) : -1
        if (index === -1) {
            tails.push({type: 'card', part})
            continue
        }
        segments.push({type: 'text', text: rest.slice(0, index).trim()}, {type: 'card', part})
        rest = rest.slice(index + fallback.length)
    }
    segments.push({type: 'text', text: rest.trim()}, ...tails)
    return segments.filter(segment => segment.type === 'card' || segment.text)
}
