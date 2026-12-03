/**
 * 系统预设文字：服务端存中文原文、动态值放 args，客户端按当前语言翻译，切换语言后旧消息跟着变
 * - 原文里的 (*) 依次代入 args；语言包 key 写成 (%M1) 的参数也会翻译（如任务状态、失败原因）
 * - 接口发来的（source 为 api）或 language: false 的不翻译，只代入参数
 * - 用于模板消息「通用文字」（msg.type 为 content）的每一段、模板标题（title + title_args）、灰色通知（notice + args）
 * - 模板的 mentions 为要 @ 的人（服务端据此提醒），显示在第一段开头
 */
import {$L} from '@/i18n'

interface Item {
    content?: unknown
    args?: unknown
    style?: unknown
    language?: unknown
}

export interface TemplateLine {
    content: string
    style: Record<string, string>
}

export interface TemplateMention {
    userid: number
    nickname: string
}

function argList(value: unknown): string[] {
    return Array.isArray(value) ? value.map(arg => typeof arg === 'string' || typeof arg === 'number' ? String(arg) : '') : []
}

function presetText(text: string, args: string[], raw: boolean): string {
    if (!raw) {
        return $L(text, ...args)
    }
    let next = 0
    return args.length ? text.replace(/\(\*\)/g, () => args[next++] ?? '') : text
}

export function templateMentions(msg: Record<string, unknown>): TemplateMention[] {
    const list = Array.isArray(msg.mentions) ? msg.mentions as unknown[] : []
    return list.flatMap(value => {
        const item = value && typeof value === 'object' ? value as Record<string, unknown> : {}
        const userid = Number(item.userid) || 0
        return userid > 0 ? [{userid, nickname: typeof item.nickname === 'string' ? item.nickname : String(userid)}] : []
    })
}

/** 预览用的一行：@ 的人 + 第一段 */
export function templateSummary(msg: Record<string, unknown>): string {
    const line = templateLines(msg)[0]?.content ?? ''
    return line ? [...templateMentions(msg).map(item => `@${item.nickname}`), line].join(' ') : ''
}

export function templateLines(msg: Record<string, unknown>): TemplateLine[] {
    const list = Array.isArray(msg.content) ? msg.content as unknown[] : [msg.content]
    return list.map(value => {
        const item: Item = typeof value === 'string' ? {content: value} : value && typeof value === 'object' ? value : {}
        const text = typeof item.content === 'string' ? item.content : ''
        const style = item.style && typeof item.style === 'object' ? item.style as Record<string, string> : {}
        return {content: presetText(text, argList(item.args), item.language === false || msg.source === 'api'), style}
    })
}

export function templateTitle(msg: Record<string, unknown>): string {
    return presetText(typeof msg.title === 'string' ? msg.title : '', argList(msg.title_args), msg.source === 'api')
}

export function noticeText(msg: Record<string, unknown>): string {
    return presetText(typeof msg.notice === 'string' ? msg.notice : '', argList(msg.args), msg.source === 'api')
}
