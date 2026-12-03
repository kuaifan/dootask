/**
 * App 原生输入栏内容（Compose）与网页编辑器 HTML 的互转
 * - 原生输入栏只有纯文本，提及以「符号 + 名称」出现在文本里，另附 mentions 按出现顺序记下 id：
 *   {text: '你好 @张三 ', mentions: [{char: '@', id: 3, name: '张三'}]}
 * - 转 HTML：依次在文本里认领对应的「@张三」转成编辑器的提及节点（结构同 dialog/input/mention.ts），认领不到的忽略；每行一个段落
 * - 转回：只有段落、换行、文字、提及、文字与地址相同的链接时没有损失；否则另带原 HTML，原生按富文本草稿处理
 */
import {MENTION_CHARS, readMention, type MentionChar} from '@/dialog/input/mention'
import {escapeHtml} from '@/utils/html'

export interface ComposeMention {
    char: MentionChar
    /** @ 为 0 时是 @所有人 */
    id: number | string
    name: string
}

export interface Compose {
    text: string
    mentions: ComposeMention[]
    /** 带格式时的编辑器 HTML（text 只是它的纯文本） */
    html?: string
}

const BOM = /﻿/g

function isMentionChar(char: unknown): char is MentionChar {
    return (MENTION_CHARS as readonly unknown[]).includes(char)
}

function mentionHtml({char, id, name}: ComposeMention): string {
    const value = escapeHtml(name)
    return `<span class="mention" data-denotation-char="${char}" data-id="${escapeHtml(String(id))}" data-value="${value}"><span contenteditable="false"><span class="ql-mention-denotation-char">${char}</span>${value}</span></span>`
}

export function composeToHtml(text: string, mentions: readonly ComposeMention[]): string {
    let html = ''
    let cursor = 0
    for (const item of mentions) {
        if (!isMentionChar(item?.char) || !item.name) {
            continue
        }
        const token = item.char + item.name
        const index = text.indexOf(token, cursor)
        if (index < 0) {
            continue
        }
        html += escapeHtml(text.slice(cursor, index)) + mentionHtml(item)
        cursor = index + token.length
    }
    html += escapeHtml(text.slice(cursor))
    // 提及节点里没有换行，按换行切段落不会切到节点内部
    return html.split('\n').map(line => line ? `<p>${line}</p>` : '<p><br></p>').join('')
}

/** 原生输入栏内容 → HTML（带 html 的原样用） */
export function composeHtml({text, mentions, html}: Partial<Compose>): string {
    return html || composeToHtml(String(text ?? ''), Array.isArray(mentions) ? mentions : [])
}

function toMention(element: HTMLElement): ComposeMention | null {
    const attrs = readMention(element)
    if (!attrs || !attrs.label) {
        return null
    }
    return {char: attrs.mentionSuggestionChar, id: /^\d+$/.test(attrs.id) ? Number(attrs.id) : attrs.id, name: attrs.label.replace(BOM, '')}
}

/** 网页的 HTML（消息原文、草稿）→ 原生输入栏内容；转纯文本会丢东西时带上原 HTML */
export function htmlToCompose(html: string): Compose {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const mentions: ComposeMention[] = []
    let lossless = true
    let text = ''

    const walk = (node: Node) => {
        for (const child of node.childNodes) {
            if (child.nodeType === Node.TEXT_NODE) {
                text += (child.textContent ?? '').replace(BOM, '')
                continue
            }
            if (!(child instanceof HTMLElement)) {
                continue
            }
            const tag = child.tagName
            if (tag === 'BR') {
                text += '\n'
                continue
            }
            if (child.classList.contains('mention') && (tag === 'SPAN' || tag === 'A')) {
                const mention = toMention(child)
                if (mention) {
                    mentions.push(mention)
                    text += mention.char + mention.name
                } else {
                    lossless = false
                    text += (child.textContent ?? '').replace(BOM, '')
                }
                continue
            }
            if (tag === 'P') {
                if (text && !text.endsWith('\n')) {
                    text += '\n'
                }
                // 空段落 <p><br></p> 本身就是一个换行
                if (child.childNodes.length === 1 && child.firstChild?.nodeName === 'BR') {
                    text += '\n'
                    continue
                }
                walk(child)
                continue
            }
            if (tag === 'A') {
                if (child.getAttribute('href') !== child.textContent) {
                    lossless = false
                }
                text += child.textContent ?? ''
                continue
            }
            if (tag !== 'SPAN') {
                lossless = false
            }
            walk(child)
        }
    }
    walk(doc.body)
    text = text.replace(/\n+$/, '')
    return lossless ? {text, mentions} : {text, mentions, html}
}
