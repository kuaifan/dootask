/**
 * 消息的一行摘要（会话列表、搜索结果、回复引用等处显示），最长 50 字
 * - 文本去掉 HTML；表情显示为 [名称]，图片显示为 [图片]
 * - Markdown 有一、二级标题时取标题，否则去掉标记符号；AI 回复生成中显示运行状态
 * - 标注、置顶、待办等操作消息前面加上操作名，后面接被操作消息的摘要
 */
import {$L} from '@/i18n'
import {decodeEntities} from '@/utils/html'
import {aiErrorText} from './ai-run'
import {noticeText, templateSummary, templateTitle} from './preset-text'

const MAX_LENGTH = 50

export interface MessageData {
    type?: string
    msg?: Record<string, unknown>
}

/** 按字符截断，超出时加 ... */
export function cutText(text: string, length = MAX_LENGTH): string {
    const chars = [...text]
    return chars.length > length ? chars.slice(0, length).join('') + '...' : text
}

const str = (value: unknown) => typeof value === 'string' ? value : ''

/** Markdown 转纯文本（只用于摘要，不追求完整语法） */
function markdownText(text: string): string {
    return text
        .replace(/```[^\n]*\n?/g, '')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, `[${$L('图片')}]`)
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
        .replace(/(\*\*|__|~~|`)/g, '')
}

function textPreview(msg: Record<string, unknown>): string {
    const ai = msg.ai as {status?: string, error?: string} | undefined
    let text = str(msg.text)
    if (ai?.status && ['queued', 'running', 'waiting_confirm'].includes(ai.status)) {
        return ai.status === 'waiting_confirm' ? $L('等待确认') : $L('正在处理...')
    }
    if (ai && text === '...') {
        if (ai.status === 'error') {
            return cutText(aiErrorText(ai.error))
        }
        return ai.status === 'cancelled' ? $L('已停止') : ''
    }
    if (!text) {
        return ''
    }
    if (msg.type === 'md') {
        text = text
            .replace(/^>\s*<tool-use>[^<]*<\/tool-use>\s*$/gm, '')
            .replace(/<\/?tool-use[^>]*>/g, '')
            .replace(/:::\s*reasoning[\s\S]*?:::/g, '')
        if (/:::\s*reasoning\s+/.test(text)) {
            return $L('思考中...')
        }
        text = text.match(/^#{1,2}\s+(.+)/m)?.[1]?.trim() || markdownText(text)
    }
    text = text
        .replace(/<img\s+class="emoticon"[^>]*?alt="(\S+)"[^>]*?>/g, '[$1]')
        .replace(/<img\s+class="emoticon"[^>]*?>/g, `[${$L('动画表情')}]`)
        .replace(/<img\s+class="browse"[^>]*?>/g, `[${$L('图片')}]`)
        .replace(/<\/p><p>/g, '</p> <p>')
        .replace(/<[^>]+>/g, '')
    return cutText(decodeEntities(text).replace(/\s+/g, ' ').trim())
}

function fileDesc(msg: Record<string, unknown>): string {
    if (msg.type === 'img') {
        return `[${$L('图片')}]`
    }
    if (msg.ext === 'mp4') {
        return `[${$L('视频')}]`
    }
    return `[${$L('文件')}] ${cutText(str(msg.name))}`
}

/** 合并转发的标题：某某的聊天记录 */
export function mergeForwardTitle(msg: Record<string, unknown>): string {
    const names = Array.isArray(msg.sender_names) ? msg.sender_names.map(String) : []
    if (names.length === 0) {
        return $L('聊天记录')
    }
    if (names.length === 1) {
        return $L('(*)的聊天记录', names[0])
    }
    if (Number(msg.sender_total) > 2) {
        return $L('(*)和(*)等人的聊天记录', names[0], names[1])
    }
    return $L('(*)和(*)的聊天记录', names[0], names[1])
}

function templateDesc(msg: Record<string, unknown>): string {
    if (msg.title_raw) {
        return str(msg.title_raw)
    }
    const list = Array.isArray(msg.list) ? msg.list as {name?: string}[] : []
    if (msg.type === 'task_list' && list.length === 1) {
        return `${templateTitle(msg)}: ${cutText(str(list[0]?.name))}`
    }
    if (msg.title) {
        return templateTitle(msg)
    }
    const line = msg.type === 'content' ? templateSummary(msg) : ''
    if (line) {
        return cutText(line)
    }
    return $L('未知的消息')
}

function actionName(type: string, action: unknown): string {
    if (type === 'tag') {
        return action === 'remove' ? $L('取消标注') : $L('标注')
    }
    if (type === 'top') {
        return action === 'remove' ? $L('取消置顶') : $L('置顶')
    }
    if (action === 'remove') {
        return $L('取消待办')
    }
    return action === 'done' ? $L('完成') : $L('设待办')
}

export function messageDesc(data: MessageData | null | undefined): string {
    const msg = data?.msg
    if (!data?.type || !msg) {
        return ''
    }
    switch (data.type) {
        case 'text':
            return textPreview(msg)
        case 'longtext':
            return msg.desc ? cutText(str(msg.desc)) : `[${$L('长文本')}]`
        case 'vote':
            return `[${$L('投票')}]${textPreview(msg)}`
        case 'word-chain':
            return `[${$L('接龙')}]${textPreview(msg)}`
        case 'record':
            return `[${$L('语音')}]`
        case 'location':
            return `[${$L('位置')}] ${cutText(str(msg.title))}`
        case 'meeting':
            return `[${$L('会议')}] ${cutText(str(msg.name))}`
        case 'file':
            return fileDesc(msg)
        case 'tag':
        case 'top':
        case 'todo':
            return `[${actionName(data.type, msg.action)}] ${messageDesc(msg.data as MessageData)}`
        case 'notice':
            return cutText(noticeText(msg))
        case 'merge-forward':
            return `[${$L('聊天记录')}] ${cutText(mergeForwardTitle(msg))}`
        case 'template':
            return templateDesc(msg)
        case 'preview':
            return str(msg.preview)
        default:
            return `[${$L('未知的消息')}]`
    }
}
