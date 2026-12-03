/**
 * Markdown 转 HTML（消息、机器人模板、客户端更新说明等共用）
 * - 允许 HTML、换行即换行；链接新窗口打开；代码块高亮 + 语言名 + 复制按钮（点击由 MarkdownView 处理）
 *   高亮只带常用语言（highlight.js common 包 + dockerfile、nginx），其他语言的代码块按自动识别
 * - 数学公式（KaTeX）、:::reasoning 思考过程块
 * - AI 回复的预处理：连续的 <tool-use> 引用行合并成一行；:::ai-action{...}::: 换成采纳 / 忽略按钮（或已处理的状态）；
 *   [文字](dootask://link/<id>) 深链换成胶囊，目录里没有的 id 退化成纯文字
 * - 内容为 "..."（流式消息还没出字）时显示闪烁光标
 * - 结果按原文缓存（最多 200 条），列表回收再挂载不重复解析
 */
import markdownIt, {type MarkdownIt} from 'markdown-it'
import hljs from 'highlight.js/lib/common'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import nginx from 'highlight.js/lib/languages/nginx'
import linkAttributes from 'markdown-it-link-attributes'
import katex from '@traptitech/markdown-it-katex'
import {isDeepLinkId} from '@/app/deep-links'
import {$L} from '@/i18n'
import {escapeHtml} from '@/utils/html'

const CACHE_MAX = 200
/** 代码块没标语言时参与自动识别的语言（全量识别单个代码块可达数百毫秒） */
const AUTO_LANGUAGES = ['javascript', 'typescript', 'json', 'xml', 'css', 'scss', 'bash', 'shell', 'python', 'java', 'go', 'php', 'sql', 'yaml', 'markdown', 'c', 'cpp', 'csharp', 'kotlin', 'swift', 'rust', 'ruby', 'dockerfile', 'nginx', 'ini']

const cache = new Map<string, string>()
let md: MarkdownIt | null = null

function codeBlock(html: string, lang: string): string {
    return `<pre class="code-block"><div class="code-block-header"><span>${escapeHtml(lang)}</span><span class="code-block-copy">${$L('复制')}</span></div><code class="hljs code-block-body">${html}</code></pre>`
}

/** :::reasoning ... ::: 块渲染成"思考过程" */
function reasoningPlugin(instance: MarkdownIt): void {
    instance.block.ruler.before('fence', 'reasoning', (state, startLine, endLine, silent) => {
        const start = state.bMarks[startLine]! + state.tShift[startLine]!
        const firstLine = state.src.slice(start, state.eMarks[startLine]).trim()
        if (!/^:::\s*reasoning(?:\s+\S+)?$/.test(firstLine)) {
            return false
        }
        if (silent) {
            return true
        }
        let nextLine = startLine + 1
        const content: string[] = []
        while (nextLine < endLine) {
            const lineStart = state.bMarks[nextLine]! + state.tShift[nextLine]!
            if (state.src.slice(lineStart, state.eMarks[nextLine]).trim() === ':::') {
                break
            }
            content.push(state.getLines(nextLine, nextLine + 1, state.tShift[nextLine]!, true))
            nextLine++
        }
        state.push('reasoning_open', 'div', 1).attrs = [['class', 'reasoning']]
        state.push('reasoning_label_open', 'div', 1).attrs = [['class', 'reasoning-label']]
        state.push('text', '', 0).content = $L('思考过程')
        state.push('reasoning_label_close', 'div', -1)
        state.push('reasoning_content_open', 'div', 1).attrs = [['class', 'reasoning-content']]
        if (content.length > 0) {
            state.md.block.parse(content.join('\n'), state.md, state.env, state.tokens)
        }
        state.push('reasoning_content_close', 'div', -1)
        state.push('reasoning_close', 'div', -1)
        state.line = nextLine + 1
        return true
    })
}

function instance(): MarkdownIt {
    if (!md) {
        hljs.registerLanguage('dockerfile', dockerfile)
        hljs.registerLanguage('nginx', nginx)
        md = markdownIt({
            html: true,
            breaks: true,
            typographer: true,
            highlight(code, language) {
                if (language && hljs.getLanguage(language)) {
                    return codeBlock(hljs.highlight(code, {language}).value, language)
                }
                return codeBlock(hljs.highlightAuto(code, AUTO_LANGUAGES).value, '')
            },
        })
        md.use(linkAttributes, {attrs: {target: '_blank', rel: 'noopener noreferrer'}})
        md.use(katex, {blockClass: 'katex-block'})
        reasoningPlugin(md)
    }
    return md
}

/** 连续的 "> <tool-use>Tool: x</tool-use>" 行（中间可夹空行）合并成一行，连续相同的记 "x × n" */
export function mergeToolUse(text: string): string {
    const pattern = /^>\s*<tool-use>Tool:\s*([^<]+)<\/tool-use>\s*$/
    const result: string[] = []
    let tools: string[] = []
    let blanks: string[] = []
    const flush = () => {
        if (tools.length === 0) {
            return
        }
        const merged: string[] = []
        let count = 0
        tools.forEach((tool, index) => {
            count++
            if (tools[index + 1] !== tool) {
                merged.push(count > 1 ? `${tool} x ${count}` : tool)
                count = 0
            }
        })
        result.push(`> <tool-use>Tool: ${merged.join(', ')}</tool-use>`)
        tools = []
    }
    for (const line of text.split('\n')) {
        const match = line.match(pattern)
        if (match) {
            blanks = []
            tools.push(match[1]!.trim())
        } else if (line.trim() === '' && tools.length > 0) {
            blanks.push(line)
        } else {
            flush()
            result.push(...blanks, line)
            blanks = []
        }
    }
    flush()
    result.push(...blanks)
    return result.join('\n')
}

const AI_ACTION_LABELS: Record<string, {apply: string, applied: string}> = {
    description: {apply: '采纳描述', applied: '已采纳'},
    subtasks: {apply: '创建子任务', applied: '已创建'},
    assignee: {apply: '指派', applied: '已指派'},
    similar: {apply: '关联', applied: '已关联'},
}

/** :::ai-action{type="" task="" msg="" userid="" related="" status=""}::: */
export function aiActions(text: string): string {
    return text.replace(/:::ai-action\{([^}]+)\}:::/g, (_, attrs: string) => {
        const params: Record<string, string> = {}
        attrs.replace(/(\w+)="([^"]+)"/g, (_match, key: string, value: string) => {
            params[key] = value
            return ''
        })
        const type = params.type ?? ''
        const labels = AI_ACTION_LABELS[type]
        if (params.status) {
            const applied = params.status === 'applied'
            const label = applied ? $L(labels?.applied ?? '已采纳') : $L('已忽略')
            return `<span class="ai-status">${applied ? '✓' : '✗'} ${label}</span>`
        }
        const query = new URLSearchParams()
        if (params.userid) {
            query.set('userid', params.userid)
        }
        if (params.related) {
            query.set('related', params.related)
        }
        const suffix = `${type}/${params.task ?? ''}/${params.msg ?? ''}${query.size ? `?${query}` : ''}`
        return `<span class="ai-actions"><a href="dootask://ai-apply/${suffix}" class="ai-apply">✓ ${$L(labels?.apply ?? '采纳')}</a> <a href="dootask://ai-dismiss/${suffix}" class="ai-dismiss">✗ ${$L('忽略')}</a></span>`
    })
}

/** [文字](dootask://link/<id>) 换成胶囊；目录里没有的 id 只留文字 */
export function deepLinkChips(text: string): string {
    return text.replace(/\[([^\]\n]+)\]\(dootask:\/\/link\/([a-z_]+)(?:\?[^)\s]*)?\)/g, (_, label: string, id: string) => {
        return isDeepLinkId(id) ? `<a href="dootask://link/${id}" class="deeplink-chip">${escapeHtml(label)}</a>` : label
    })
}

/** 渲染结果的收尾：只取 <body> 里的内容，去掉 link / script / style，图片包一层，链接一律新窗口 */
function tidy(html: string): string {
    const body = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i)
    return (body ? body[1]! : html)
        .replace(/<(link|script|style)[^>]*>[\s\S]*?<\/\1>|<(link|script|style)[^>]*\/?>/gi, '')
        .replace(/<img\s+[^>]*?>/g, tag => `<div class="image-box">${tag}</div>`)
        .replace(/<a\s+([^>]*)>/gi, (tag, attrs: string) => {
            if (attrs.includes('dootask://')) {
                return tag
            }
            return attrs.includes('target=')
                ? tag.replace(/target=(['"])[^'"]*\1/i, 'target="_blank"')
                : `<a ${attrs} target="_blank" rel="noopener noreferrer">`
        })
}

export function renderMarkdown(text: string): string {
    if (text === '...') {
        return '<div class="input-blink"></div>'
    }
    const cached = cache.get(text)
    if (cached !== undefined) {
        cache.delete(text)
        cache.set(text, cached)
        return cached
    }
    const source = deepLinkChips(aiActions(mergeToolUse(text.replace(/:::\s*reasoning\s*[\r\n]*\s*:::/g, ''))))
    const html = tidy(instance().render(source))
    cache.set(text, html)
    if (cache.size > CACHE_MAX) {
        cache.delete(cache.keys().next().value!)
    }
    return html
}
