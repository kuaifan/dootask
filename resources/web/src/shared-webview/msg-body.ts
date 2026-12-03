/**
 * 原生页的消息体：把网页的消息转成原生可直接渲染的结构（协议见 App 仓库 docs/chat-rewrite/bridge.md「消息体」）
 * - 文本、Markdown、长文本、模板消息先成 HTML，再解析为块结构；图片带显示比例，原生先占好位，图片晚到不会撑动列表
 * - 其余类型取渲染需要的字段；系统消息拆成「用户 + 文字」片段，名字由原生按成员资料填
 * - 普通文本消息里网页编辑器每行一个段落，相邻段落合并成一段、以换行分隔；Markdown 的段落保留为独立的块
 * - 消息正文对象不变时（消息存进 store 时沿用同一对象）直接用上次的结果
 */
import {createApp, defineComponent, h} from 'vue'
import {getActivePinia} from 'pinia'
import {$L} from '@/i18n'
import {fitImage} from '@/media/fit-image'
import {originalImage} from '@/media/preview'
import {microAppLinkConfig, okrDetailsApp} from '@/microapp/config'
import {apiUrl} from '@/platform/url'
import {renderMarkdown} from '@/ui/markdown/render'
import {ui} from '@/ui'
import {mergeForwardTitle, messageDesc, type MessageData} from '@/dialog/message-desc'
import type {DialogMessage} from '@/dialog/types'
import {noticeText} from '@/dialog/preset-text'
import {provideReadonlyMessageList} from '@/dialog/views/context'
import TemplateContent from '@/dialog/views/TemplateContent.vue'

export interface Run {
    text: string
    b?: true
    i?: true
    u?: true
    s?: true
    code?: true
    href?: string
    mention?: 'user' | 'me' | 'task'
    id?: number
    /** 点了要打开的微应用（`.open-micro-app` 元素、OKR 标签） */
    app?: object
    /** 点了要填进输入栏的命令：set 替换、insert 插入 */
    fill?: 'set' | 'insert'
}

export interface ImageBlock {
    t: 'img'
    src: string
    width: number
    height: number
    url?: string
    emoticon?: true
    alt?: string
}

export interface ListItem {
    mark: 'ordered' | 'bullet' | 'checked' | 'unchecked'
    num?: number
    indent?: number
    /** 待办项在整条消息里的序号（勾选时交给后端定位） */
    index?: number
    blocks: Block[]
}

export type Block
    = | {t: 'p', runs: Run[]}
        | {t: 'h', level: number, runs: Run[]}
        | {t: 'quote' | 'reasoning', blocks: Block[]}
        | {t: 'list', items: ListItem[]}
        | {t: 'code', lang: string, text: string}
        | {t: 'math', text: string, mathml: string}
        | {t: 'table', head: boolean, rows: Run[][][]}
        | {t: 'hr'}
        | ImageBlock

export type SystemPart = {userid: number} | {text: string}

export interface VoteOption {
    id: number | string
    text: string
    voters: number[]
    count: number
    percent: number
}

export type Body
    = | {kind: 'rich', blocks: Block[], long?: true, sticker?: true}
        | {kind: 'typing' | 'unknown'}
        | {kind: 'image' | 'video', src: string, width: number, height: number, url: string}
        | {kind: 'file', name: string, ext: string, size: number}
        | {kind: 'record', url: string, duration: number, text: string}
        | {kind: 'location', title: string, address: string, lng: number, lat: number}
        | {kind: 'meeting', name: string, ended: boolean, creatorId: number, meetingId: string}
        | {kind: 'vote', blocks: Block[], multiple: boolean, anonymous: boolean, options: VoteOption[], voted: boolean, active: boolean, own: boolean}
        | {kind: 'wordChain', blocks: Block[], creatorId: number, example: string, entries: string[]}
        | {kind: 'mergeForward', title: string, lines: {userid: number, text: string}[], count: number}
        | {kind: 'template', blocks: Block[]}
        | {kind: 'system', parts: SystemPart[]}

export interface MsgReply {
    id: number
    userid: number
    /** 原消息是 AI 助手时的名字 */
    name: string
    text: string
    thumb?: string
}

export interface MsgContent {
    body: Body
    reply: MsgReply | null
    forward: {userid: number} | null
}

const IMAGE_MAX_RATIO = 3

type Json = Record<string, unknown>

const isJson = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown) => typeof value === 'string' ? value : (typeof value === 'number' ? String(value) : '')
const num = (value: unknown) => Number(value) || 0
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []

function remoteUrl(): string {
    return apiUrl('../')
}

/** 相对地址、{{RemoteURL}} 换成服务器上的完整地址 */
export function absoluteUrl(url: unknown): string {
    const value = str(url).replaceAll('{{RemoteURL}}', remoteUrl())
    if (!value) {
        return ''
    }
    return /^(https?:|data:|file:|dootask:|mailto:|tel:)/i.test(value) ? value : apiUrl(`../${value.replace(/^\/+/, '')}`)
}

/** 图片地址与显示比例：过长过宽的图取服务器裁剪的缩略图，比例同步收窄 */
function imageSource(src: unknown, width: unknown, height: unknown): {src: string, width: number, height: number} {
    return fitImage(absoluteUrl(src), num(width), num(height), {max: Infinity, ratio: IMAGE_MAX_RATIO, cropLongOnly: true, remote: remoteUrl()})
}

/** HTML 转纯文本：段落、换行转为换行符，表情图转为 [名称]，其余图片转为 [图片]（DOMParser 解析，不执行脚本、不加载图片） */
export function htmlToText(html: string): string {
    if (!html || !/[<&]/.test(html)) {
        return (html || '').trim()
    }
    const marked = html
        .replace(/<img\s+class="emoticon"[^>]*?alt="(\S+)"[^>]*?>/g, '[$1]')
        .replace(/<img[^>]*>/g, `[${$L('图片')}]`)
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>\s*<p[^>]*>/gi, '\n')
    return (new DOMParser().parseFromString(marked, 'text/html').body.textContent ?? '').trim()
}

/** 消息摘要的纯文本 */
export function descText(data: unknown): string {
    return htmlToText(messageDesc(isJson(data) ? data as MessageData : null))
}

// ---------------------------------------------------------------- 消息内容

const contentCache = new WeakMap<object, {userId: number, content: MsgContent}>()

/** 消息内容 {body, reply, forward}：只取决于消息正文与当前用户（@我 的高亮依赖它） */
export function msgContent(message: DialogMessage, userId: number): MsgContent {
    const msg = isJson(message.msg) ? message.msg : {}
    const cached = contentCache.get(msg)
    if (cached && cached.userId === userId) {
        return cached.content
    }
    const type = message.type ?? ''
    const content: MsgContent = {
        body: ['text', 'longtext', 'vote', 'word-chain'].includes(type)
            ? richTypeBody(type, msg, userId)
            : plainBody(type, message, msg),
        reply: replyInfo(message, msg),
        forward: forwardInfo(message, msg),
    }
    if (isJson(message.msg)) {
        contentCache.set(msg, {userId, content})
    }
    return content
}

/** 消息里引用到的用户（发送人以外：引用、转发、标注人、系统消息里的人、投票人、接龙与会议的发起人） */
export function msgRefUserids({body, reply, forward}: MsgContent, tag = 0): number[] {
    const ids: number[] = [tag]
    if (reply) {
        ids.push(reply.userid)
    }
    if (forward) {
        ids.push(forward.userid)
    }
    switch (body.kind) {
        case 'system':
            body.parts.forEach(part => 'userid' in part && ids.push(part.userid))
            break
        case 'mergeForward':
            body.lines.forEach(line => ids.push(line.userid))
            break
        case 'vote':
            body.options.forEach(option => ids.push(...option.voters))
            break
        case 'wordChain':
        case 'meeting':
            ids.push(body.creatorId)
            break
        default:
            break
    }
    return ids.filter(id => id > 0)
}

function replyInfo(message: DialogMessage, msg: Json): MsgReply | null {
    const data = msg.reply_data
    if (!message.reply_id || !isJson(data) || !data.userid) {
        return null
    }
    const inner = isJson(data.msg) ? data.msg : {}
    const info: MsgReply = {
        id: message.reply_id,
        userid: num(data.userid),
        name: num(data.userid) === -1 ? str(inner.nickname) : '',
        text: descText(data),
    }
    if (data.type === 'file' && inner.type === 'img') {
        info.thumb = absoluteUrl(inner.thumb)
    }
    return info
}

function forwardInfo(message: DialogMessage, msg: Json): {userid: number} | null {
    const data = msg.forward_data
    if (!message.forward_id || !isJson(data) || !data.show || !data.userid) {
        return null
    }
    return {userid: num(data.userid)}
}

/** 表情回应 [{symbol, count, mine}] */
export function reactions(message: DialogMessage, userId: number): {symbol: string, count: number, mine: boolean}[] {
    return list(message.emoji)
        .filter((item): item is {symbol: string, userids: number[]} => isJson(item) && !!item.symbol && Array.isArray(item.userids) && item.userids.length > 0)
        .map(item => ({symbol: item.symbol, count: item.userids.length, mine: item.userids.includes(userId)}))
}

// ---------------------------------------------------------------- 富文本类

/** Markdown → 块结构（AI 回复正文、流式输出等不在消息正文里的文字） */
export function markdownBlocks(text: string, userId: number): Block[] {
    return parseRich(renderMarkdown(text || ''), {userId, markdown: true})
}

/** 网页编辑器的 HTML → 块结构（长文全文、带格式草稿的预览、任务描述） */
export function htmlBlocks(html: string, userId: number): Block[] {
    return parseRich(html || '', {userId, markdown: false})
}

/** 长文全文（dialog/msg/detail 的 content）→ 块结构 */
export function longTextBlocks({type, content}: {type?: string, content?: string}, userId: number): Block[] {
    return type === 'md' ? markdownBlocks(content ?? '', userId) : htmlBlocks(content ?? '', userId)
}

/** 文本消息的消息体（流式输出时用覆盖的正文） */
export function textBody(msg: Json, userId: number): Body {
    return richTypeBody('text', msg, userId)
}

/** 模板消息（审批、任务列表、文件下载、机器人回复等）：用网页的模板组件渲染后按富文本解析，内容始终与网页一致 */
function templateBlocks(message: DialogMessage): Block[] {
    const pinia = getActivePinia()
    // 模板组件要在消息列表里（点击交给列表处理），这里只取渲染结果，给一个只读列表
    const root = defineComponent(() => {
        provideReadonlyMessageList(() => [message])
        return () => h(TemplateContent, {message, self: false})
    })
    const app = createApp(root).use(ui)
    if (pinia) {
        app.use(pinia)
    }
    const element = document.createElement('div')
    app.mount(element)
    const html = element.innerHTML
    app.unmount()
    return parseRich(html, {markdown: true})
}

function richTypeBody(type: string, msg: Json, userId: number): Body {
    const blocks = msg.type === 'md' ? markdownBlocks(str(msg.text), userId) : htmlBlocks(str(msg.text), userId)
    switch (type) {
        case 'longtext':
            return {kind: 'rich', blocks, long: true}
        case 'vote':
            return voteBody(msg, blocks, userId)
        case 'word-chain': {
            const items = list(msg.list).filter(isJson)
            return {
                kind: 'wordChain',
                blocks,
                creatorId: num(msg.createid) || num(msg.userid),
                example: str(items.find(item => item.type === 'case')?.text),
                entries: items.filter(item => item.type !== 'case' && str(item.text)).map(item => str(item.text)),
            }
        }
        default:
            if (msg.type === 'md' && str(msg.text).trim() === '...') {
                return {kind: 'typing'}
            }
            return isSticker(blocks) ? {kind: 'rich', blocks, sticker: true} : {kind: 'rich', blocks}
    }
}

function voteBody(msg: Json, blocks: Block[], userId: number): Body {
    const votes = list(msg.votes).filter(isJson)
    const anonymous = num(msg.anonymous) === 1
    return {
        kind: 'vote',
        blocks,
        multiple: num(msg.multiple) === 1,
        anonymous,
        options: list(msg.list).filter(isJson).map(item => {
            const voters = votes.filter(vote => list(vote.votes).includes(item.id))
            return {
                id: item.id as number | string,
                text: str(item.text),
                // 匿名投票不给投票人
                voters: anonymous ? [] : voters.map(vote => num(vote.userid)),
                count: voters.length,
                percent: voters.length ? Math.round(voters.length / votes.length * 100) : 0,
            }
        }),
        voted: votes.some(vote => num(vote.userid) === userId),
        // state 为 1 时投票进行中；发起人可以再次发送、结束
        active: num(msg.state) === 1,
        own: num(msg.userid) === userId,
    }
}

/** 只有一张表情图的消息按贴纸显示（不套气泡） */
function isSticker(blocks: Block[]): boolean {
    return blocks.length === 1 && blocks[0]!.t === 'img' && !!blocks[0]!.emoticon
}

// ---------------------------------------------------------------- HTML → 块结构

interface ParseContext {
    userId?: number
    markdown: boolean
    /** 正文里 li 的计数（待办项的序号） */
    li: {n: number}
    app?: object
}

type Marks = Omit<Run, 'text'>

/** 解析中的行内片段：图片以 {image} 带出，由 runsToBlocks 拆成图片块 */
type Piece = (Run & {image?: undefined}) | {image: ImageBlock, text?: undefined}

function parseRich(html: string, {userId, markdown}: {userId?: number, markdown: boolean}): Block[] {
    const source = html.trim().replace(/(\n\x20*){3,}/g, '\n\n')
    if (!source) {
        return []
    }
    const doc = new DOMParser().parseFromString(source, 'text/html')
    const blocks = parseBlocks(doc.body, {userId, markdown, li: {n: 0}})
    return markdown ? blocks : mergeParagraphs(blocks)
}

function isBlankRuns(runs: Piece[]): boolean {
    return runs.every(run => !run.image && !run.mention && /^\s*$/.test(run.text))
}

function mergeParagraphs(blocks: Block[]): Block[] {
    const out: Block[] = []
    for (const block of blocks) {
        const last = out.at(-1)
        if (block.t === 'p' && last?.t === 'p') {
            // 空段落（<p><br></p>）就是一个空行
            last.runs = [...last.runs, {text: '\n'}, ...(isBlankRuns(block.runs) ? [] : block.runs)]
        } else if (block.t === 'quote' && last?.t === 'quote') {
            // 编辑器里引用是逐行一个 <blockquote>
            last.blocks = mergeParagraphs([...last.blocks, ...block.blocks])
        } else {
            out.push(block.t === 'p' ? {t: 'p', runs: isBlankRuns(block.runs) ? [] : block.runs} : block)
        }
    }
    for (const block of out) {
        if (block.t === 'p') {
            block.runs = textRuns(trimRuns(block.runs))
        }
    }
    return out.filter(block => block.t !== 'p' || block.runs.length > 0)
}

/** 去掉段首段尾的空行 */
function trimRuns(runs: Run[]): Run[] {
    const items = runs.map(run => ({...run}))
    const blank = (run: Run | undefined) => !!run && !run.mention && /^\s*$/.test(run.text)
    while (blank(items[0])) {
        items.shift()
    }
    while (blank(items.at(-1))) {
        items.pop()
    }
    if (items.length) {
        items[0]!.text = items[0]!.text.replace(/^\n+/, '')
        items.at(-1)!.text = items.at(-1)!.text.replace(/\n+$/, '')
    }
    return items.filter(run => run.text !== '')
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'UL', 'OL', 'PRE', 'TABLE', 'HR', 'IMG', 'SECTION', 'ARTICLE', 'DETAILS'])

function isBlockNode(element: Element): boolean {
    return BLOCK_TAGS.has(element.tagName) || element.classList.contains('katex-display')
}

/** 容器的子节点 → 块；连续的行内节点收成一个段落 */
function parseBlocks(container: Element, ctx: ParseContext): Block[] {
    const blocks: Block[] = []
    let inline: Piece[] = []
    const flush = () => {
        const runs = cleanRuns(inline)
        inline = []
        // 块之间的空白文字（排版用的换行）不成段；空段落由 parseBlock 的 P 分支处理
        if (!isBlankRuns(runs)) {
            blocks.push(...runsToBlocks(ctx.markdown ? collapseSpaces(runs) : runs))
        }
    }
    for (const node of container.childNodes) {
        if (node instanceof Element && isBlockNode(node)) {
            flush()
            blocks.push(...parseBlock(node, ctx))
        } else {
            inline.push(...parseInline(node, ctx, baseMarks(ctx)))
        }
    }
    flush()
    return blocks
}

/** 段落里的图片拆出来自成一块，前后文字各成一段 */
function runsToBlocks(runs: Piece[]): Block[] {
    const blocks: Block[] = []
    let text: Run[] = []
    const push = () => {
        if (text.length) {
            blocks.push({t: 'p', runs: text})
        }
        text = []
    }
    for (const run of runs) {
        if (run.image) {
            push()
            blocks.push(run.image)
        } else {
            text.push(run)
        }
    }
    push()
    return blocks
}

/**
 * Markdown 按 HTML 规则排版：文字节点里的空白已在 parseInline 折叠成一个空格，换行只来自 <br>；
 * 这里去掉换行两侧与段落首尾的空格（代码片段除外）
 */
function collapseSpaces(runs: Piece[]): Piece[] {
    const items = runs.map(run => (run.image || run.code ? run : {...run, text: run.text.replace(/ *\n */g, '\n')}))
    items.forEach((run, index) => {
        if (run.image || run.code) {
            return
        }
        const prev = items[index - 1]
        const next = items[index + 1]
        if (!prev || prev.image || prev.text.endsWith('\n')) {
            run.text = run.text.replace(/^ +/, '')
        }
        if (!next || next.image || next.text.startsWith('\n')) {
            run.text = run.text.replace(/ +$/, '')
        }
    })
    return items.filter(run => run.image || run.text !== '')
}

/** 标题、表格单元格只留文字 */
function textRuns(runs: Piece[]): Run[] {
    return cleanRuns(runs).filter((run): run is Run => !run.image)
}

/** 块里的文字从这些标记起步：在 `.open-micro-app` 块里时都带上微应用 */
function baseMarks(ctx: ParseContext): Marks {
    return ctx.app ? {app: ctx.app} : {}
}

function parseBlock(element: Element, source: ParseContext): Block[] {
    const cls = element.classList
    const ctx = cls.contains('open-micro-app') && element instanceof HTMLElement ? {...source, app: microAppLinkConfig(element.dataset) ?? undefined} : source
    switch (element.tagName) {
        case 'H1':
        case 'H2':
        case 'H3':
        case 'H4':
        case 'H5':
        case 'H6': {
            const runs = textRuns(parseInlineChildren(element, ctx, baseMarks(ctx)))
            return runs.length ? [{t: 'h', level: Number(element.tagName.slice(1)), runs}] : []
        }
        case 'BLOCKQUOTE': {
            const blocks = ctx.markdown ? parseBlocks(element, ctx) : mergeParagraphs(parseBlocks(element, ctx))
            return blocks.length ? [{t: 'quote', blocks}] : []
        }
        case 'UL':
        case 'OL':
            return parseList(element, ctx)
        case 'PRE': {
            const code = element.querySelector('code')
            const lang = element.querySelector('.code-block-header > span:first-child')
            return [{t: 'code', lang: lang?.textContent?.trim() ?? '', text: (code ?? element).textContent?.replace(/\n$/, '') ?? ''}]
        }
        case 'TABLE':
            return parseTable(element, ctx)
        case 'HR':
            return [{t: 'hr'}]
        case 'P': {
            // 编辑器的空段落是空行，合并段落时要用到；Markdown 的空段落直接丢掉
            const blocks = parseBlocks(element, ctx)
            return blocks.length || ctx.markdown ? blocks : [{t: 'p', runs: []}]
        }
        case 'IMG': {
            const image = parseImage(element)
            return image ? [image] : []
        }
        default:
            break
    }
    if (cls.contains('katex-display')) {
        // 只取 MathML（系统 WebView 能直接显示，不用带 KaTeX 样式）；公式写错时 KaTeX 不产出 MathML，退回显示源码
        const math = element.querySelector('math')
        return math
            ? [{t: 'math', text: katexSource(element), mathml: math.outerHTML}]
            : [{t: 'code', lang: 'latex', text: katexSource(element)}]
    }
    if (cls.contains('reasoning')) {
        const content = element.querySelector('.reasoning-content')
        const blocks = content ? parseBlocks(content, ctx) : []
        return blocks.length ? [{t: 'reasoning', blocks}] : []
    }
    if (cls.contains('input-blink')) {
        return []
    }
    // 其余容器（div、details 等）展开为子块
    return parseBlocks(element, ctx)
}

const LIST_MARKS = ['ordered', 'bullet', 'checked', 'unchecked'] as const

/**
 * 列表：网页编辑器的列表都是 <ol>，类型在每个 <li data-list> 上，缩进用 ql-indent-N；Markdown 的是常规嵌套列表；
 * 任务描述（TinyMCE）的待办是 <ul class="tox-checklist">，已勾选的项带 tox-checklist--checked
 */
function parseList(element: Element, ctx: ParseContext): Block[] {
    const checklist = element.classList.contains('tox-checklist')
    const fallback = element.tagName === 'OL' ? 'ordered' : 'bullet'
    const start = Number(element.getAttribute('start')) || 1
    const counters: number[] = []
    const items: ListItem[] = []
    for (const li of element.children) {
        if (li.tagName !== 'LI') {
            continue
        }
        const data = li.getAttribute('data-list')
        const mark = checklist
            ? (li.classList.contains('tox-checklist--checked') ? 'checked' : 'unchecked')
            : (LIST_MARKS.find(item => item === data) ?? fallback)
        const indent = Number(/\bql-indent-(\d+)\b/.exec(li.className)?.[1] ?? 0)
        // 编号：同一缩进连续的有序项递增，遇到更浅的项时更深层重新计数
        counters.length = indent + 1
        // index：li 在正文里的序号（含其它列表、嵌套项），勾选待办时交给后端定位
        const index = ctx.li.n++
        const item: ListItem = {mark, blocks: mergeParagraphs(parseBlocks(li, ctx))}
        if (mark === 'checked' || mark === 'unchecked') {
            item.index = index
        }
        if (mark === 'ordered') {
            counters[indent] = (counters[indent] || start - 1) + 1
            item.num = counters[indent]
        } else {
            counters[indent] = 0
        }
        if (indent > 0) {
            item.indent = indent
        }
        items.push(item)
    }
    return items.length ? [{t: 'list', items}] : []
}

function parseTable(element: Element, ctx: ParseContext): Block[] {
    const rows: Run[][][] = []
    let head = false
    element.querySelectorAll('tr').forEach((tr, index) => {
        const cells: Run[][] = []
        for (const cell of tr.children) {
            if (cell.tagName === 'TD' || cell.tagName === 'TH') {
                cells.push(textRuns(parseInlineChildren(cell, ctx, baseMarks(ctx))))
                head ||= index === 0 && cell.tagName === 'TH'
            }
        }
        if (cells.length) {
            rows.push(cells)
        }
    })
    return rows.length ? [{t: 'table', head, rows}] : []
}

function parseImage(element: Element): ImageBlock | null {
    const src = element.getAttribute('src')
    if (!src) {
        return null
    }
    // 任务描述（TinyMCE）的图片可能没有 width / height，原图尺寸记在 original-width / original-height
    const block: ImageBlock = {
        t: 'img',
        ...imageSource(src, element.getAttribute('width') || element.getAttribute('original-width'), element.getAttribute('height') || element.getAttribute('original-height')),
    }
    if (element.classList.contains('emoticon')) {
        block.emoticon = true
        block.alt = element.getAttribute('alt') ?? ''
    } else {
        block.url = absoluteUrl(originalImage(src))
    }
    return block
}

function katexSource(element: Element): string {
    const annotation = element.querySelector('annotation[encoding="application/x-tex"]')
    return (annotation ?? element).textContent?.trim() ?? ''
}

function parseInlineChildren(element: Element, ctx: ParseContext, marks: Marks): Piece[] {
    return [...element.childNodes].flatMap(node => parseInline(node, ctx, marks))
}

function parseInline(node: Node, ctx: ParseContext, marks: Marks): Piece[] {
    if (node.nodeType === Node.TEXT_NODE) {
        const raw = (node.textContent ?? '').replace(/﻿/g, '')
        const text = ctx.markdown
            ? raw.replace(/[ \t\r\n]+/g, ' ').replace(/ /g, ' ')
            : raw.replace(/ /g, ' ').replaceAll('{{RemoteURL}}', remoteUrl())
        return text ? linkify(text, marks) : []
    }
    if (!(node instanceof Element)) {
        return []
    }
    const cls = node.classList
    switch (node.tagName) {
        case 'BR':
            return [{...marks, text: '\n'}]
        case 'IMG': {
            const image = parseImage(node)
            return image ? [{image}] : []
        }
        case 'STRONG':
        case 'B':
            return parseInlineChildren(node, ctx, {...marks, b: true})
        case 'EM':
        case 'I':
            return parseInlineChildren(node, ctx, {...marks, i: true})
        case 'U':
            return parseInlineChildren(node, ctx, {...marks, u: true})
        case 'S':
        case 'DEL':
        case 'STRIKE':
            return parseInlineChildren(node, ctx, {...marks, s: true})
        case 'CODE':
            return [{...marks, code: true, text: node.textContent ?? ''}]
        case 'A': {
            const href = absoluteUrl(node.getAttribute('href'))
            return parseInlineChildren(node, ctx, href ? {...marks, href} : marks)
        }
        case 'SPAN':
            if (cls.contains('mention')) {
                const id = Number(node.getAttribute('data-id')) || 0
                const text = node.textContent ?? ''
                if (cls.contains('okr')) {
                    return [{...marks, text, app: okrDetailsApp(id)}]
                }
                return [{...marks, text, mention: cls.contains('task') ? 'task' : (id === ctx.userId ? 'me' : 'user'), id}]
            }
            if (cls.contains('mark-set') || cls.contains('mark-insert')) {
                return [{...marks, text: node.textContent ?? '', fill: cls.contains('mark-set') ? 'set' : 'insert'}]
            }
            if (cls.contains('katex')) {
                return [{...marks, code: true, text: katexSource(node)}]
            }
            break
        default:
            break
    }
    if (node.tagName === 'SCRIPT' || node.tagName === 'STYLE') {
        return []
    }
    const inner = cls.contains('open-micro-app') && node instanceof HTMLElement ? {...marks, app: microAppLinkConfig(node.dataset) ?? undefined} : marks
    if (isBlockNode(node)) {
        // 行内上下文（标题、单元格、加粗等）里嵌了块，只取文字
        return [{...inner, text: node.textContent ?? ''}]
    }
    return parseInlineChildren(node, ctx, inner)
}

const URL_REG = /https?:\/\/[\w=?./&\-:+%;#@,!~]+/g

/** 纯文本里的网址转为链接（已在链接、代码里的不处理） */
function linkify(text: string, marks: Marks): Run[] {
    if (marks.href || marks.code || !/https?:\/\//.test(text)) {
        return [{...marks, text}]
    }
    const runs: Run[] = []
    let last = 0
    for (const match of text.matchAll(URL_REG)) {
        if (match.index > last) {
            runs.push({...marks, text: text.slice(last, match.index)})
        }
        runs.push({...marks, text: match[0], href: match[0]})
        last = match.index + match[0].length
    }
    if (last < text.length) {
        runs.push({...marks, text: text.slice(last)})
    }
    return runs
}

const MARK_KEYS = ['b', 'i', 'u', 's', 'code', 'href', 'app'] as const

/** 整理片段：丢掉空文字，合并标记相同的相邻文字；图片片段原样保留，由调用方拆块或丢弃 */
function cleanRuns(runs: Piece[]): Piece[] {
    const out: Piece[] = []
    for (const run of runs) {
        if (run.image) {
            out.push(run)
            continue
        }
        if (!run.text) {
            continue
        }
        const last = out.at(-1)
        // @成员、快捷命令各自独立，不与相邻文字合并；app 是同一个微应用元素里解析出的同一个配置对象
        if (last && !last.image && !last.mention && !run.mention && !last.fill && !run.fill && MARK_KEYS.every(key => (last[key] ?? false) === (run[key] ?? false))) {
            last.text += run.text
        } else {
            out.push({...run})
        }
    }
    return out
}

// ---------------------------------------------------------------- 其它类型

function plainBody(type: string, message: DialogMessage, msg: Json): Body {
    const senderId = message.userid
    switch (type) {
        case 'file':
            return fileBody(msg)
        case 'record':
            return {kind: 'record', url: absoluteUrl(msg.path), duration: num(msg.duration), text: str(msg.text)}
        case 'location':
            return {kind: 'location', title: str(msg.title), address: str(msg.address), lng: num(msg.lng), lat: num(msg.lat)}
        case 'meeting':
            return {kind: 'meeting', name: str(msg.name), ended: !!msg.end_at, creatorId: num(msg.userid), meetingId: str(msg.meetingid)}
        case 'merge-forward':
            return {
                kind: 'mergeForward',
                title: mergeForwardTitle(msg),
                lines: list(msg.preview).filter(isJson).slice(0, 3).map(item => ({userid: num(item.userid), text: descText(item)})),
                count: num(msg.count),
            }
        case 'template':
            return {kind: 'template', blocks: templateBlocks(message)}
        case 'tag':
        case 'top': {
            const removed = msg.action === 'remove'
            const action = type === 'tag' ? (removed ? $L('取消标注') : $L('标注了')) : (removed ? $L('取消置顶') : $L('置顶了'))
            return systemBody([{userid: senderId}, {text: action}, {text: `"${descText(msg.data)}"`}])
        }
        case 'todo':
            return todoBody(msg, senderId)
        case 'notice':
            return systemBody([{text: noticeText(msg)}])
        case 'withdraw':
            return systemBody([{text: $L('你撤回了一条消息')}])
        default:
            return {kind: 'unknown'}
    }
}

function fileBody(msg: Json): Body {
    if (msg.type === 'img') {
        return {kind: 'image', ...imageSource(msg.thumb, msg.width, msg.height), url: absoluteUrl(msg.path)}
    }
    if (msg.ext === 'mp4' && num(msg.width) > 0 && num(msg.height) > 0) {
        return {kind: 'video', ...imageSource(msg.thumb, msg.width, msg.height), url: absoluteUrl(msg.path)}
    }
    return {kind: 'file', name: str(msg.name), ext: str(msg.ext).toLowerCase(), size: num(msg.size)}
}

function todoBody(msg: Json, senderId: number): Body {
    const desc = {text: `"${descText(msg.data)}"`}
    const data = isJson(msg.data) ? msg.data : {}
    if (msg.action === 'done') {
        const done = list(data.done_userids).map(num)
        return systemBody([...userParts(done.length ? done : [senderId]), {text: $L('完成')}, desc])
    }
    if (msg.action === 'remove') {
        return systemBody([{userid: senderId}, {text: $L('取消待办')}, desc])
    }
    const targets = String(data.userids ?? '').split(',').map(num).filter(id => id > 0)
    const parts: SystemPart[] = [{userid: senderId}, {text: $L('设待办')}, desc]
    if (targets.length) {
        parts.push({text: $L('[todo_target].给')}, ...userParts(targets))
    }
    return systemBody(parts)
}

/** 用户列表最多列 3 个，其余显示 +N */
function userParts(userids: number[]): SystemPart[] {
    const parts: SystemPart[] = userids.slice(0, 3).map(userid => ({userid}))
    if (userids.length > 3) {
        parts.push({text: `+${userids.length - 3}`})
    }
    return parts
}

function systemBody(parts: SystemPart[]): Body {
    return {kind: 'system', parts}
}
