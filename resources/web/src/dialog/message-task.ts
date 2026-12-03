/**
 * 文本消息转成任务描述的 HTML（消息菜单「新任务」、App 原生会话页 msg.newTask 共用）
 * - Markdown：去掉 AI 的操作按钮、思考过程与工具调用记录，只按普通 Markdown 排版（不带气泡里的代码高亮、公式等）
 * - 富文本：服务器地址换回来，列表按 data-list 拆回无序 / 有序 / 清单，清单换成任务编辑器的格式（tox-checklist）
 * - 图片用原图，不用缩略图
 */
import markdownIt, {type MarkdownIt} from 'markdown-it'
import {apiUrl} from '@/platform/url'
import {toEditorHtml} from './input/format'
import type {DialogMessage} from './types'

let md: MarkdownIt | null = null

function markdownHtml(text: string): string {
    md ??= markdownIt({breaks: true, linkify: true})
    const source = text
        .replace(/:::ai-action\{[^}]*\}:::/g, '')
        .replace(/^:::\s*reasoning[^\n]*\n[\s\S]*?^:::\s*$/gm, '')
        .replace(/^>\s*<tool-use>[\s\S]*?<\/tool-use>\s*$/gm, '')
        .trim()
    return md.render(source).trim()
}

function checklists(html: string): string {
    const template = document.createElement('template')
    template.innerHTML = html
    template.content.querySelectorAll('ul[data-type="taskList"]').forEach(list => {
        list.removeAttribute('data-type')
        list.className = 'tox-checklist'
        list.querySelectorAll(':scope > li').forEach(item => {
            const checked = item.getAttribute('data-checked') === 'true'
            item.removeAttribute('data-type')
            item.removeAttribute('data-checked')
            if (checked) {
                item.className = 'tox-checklist--checked'
            }
        })
    })
    return template.innerHTML
}

export function messageTaskContent(message: DialogMessage): string {
    const text = String(message.msg?.text ?? '')
    const html = message.msg?.type === 'md'
        ? markdownHtml(text)
        : checklists(toEditorHtml(text.replaceAll('{{RemoteURL}}', apiUrl('../'))))
    return html.replace(/<img[^>]*?src=(["'])([^"']+?)(_thumb\.(png|jpg|jpeg))?\1[^>]*?>/g, '<img src="$2">')
}
