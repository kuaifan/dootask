/**
 * 采集用户当前页面可视区域（viewport）内的真实可见正文与选区文本
 * - 严格排除 AI 助手浮窗自身 DOM（[data-ai-assistant-ui]）、隐藏节点与脚本/样式
 * - 保留标题、列表项、表格行结构，合并多余空白并限长，供 AI 助手回答「整理当前页面内容」类需求
 */
import {activeDocumentSelection} from '../editor-bridge'

const DEFAULT_MAX_CHARS = 6000
const MAX_SELECTION_CHARS = 2000

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'CANVAS', 'VIDEO', 'AUDIO', 'IFRAME', 'HEAD'])
const BLOCK_TAGS = new Set([
    'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIALOG', 'DIV', 'DL', 'DT',
    'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'HEADER', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY',
    'THEAD', 'TFOOT', 'TR', 'UL',
])
const HEADING_LEVEL: Record<string, number> = {H1: 1, H2: 2, H3: 3, H4: 4, H5: 5, H6: 6}

export interface VisibleContentResult {
    text: string
    truncated: boolean
}

function isSkippedElement(el: Element): boolean {
    if (SKIP_TAGS.has(el.tagName)) {
        return true
    }
    if (el.hasAttribute('data-ai-assistant-ui') || el.getAttribute('aria-hidden') === 'true' || el.hasAttribute('hidden')) {
        return true
    }
    const win = el.ownerDocument?.defaultView
    if (win) {
        const style = win.getComputedStyle(el)
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
            return true
        }
    }
    return false
}

function hasLayoutMetrics(doc: Document): boolean {
    const win = doc.defaultView
    if (!win || win.innerWidth <= 0 || win.innerHeight <= 0 || !doc.body) {
        return false
    }
    const rect = doc.body.getBoundingClientRect()
    return rect.width > 0 || rect.height > 0
}

function intersectsViewport(el: Element, vw: number, vh: number): boolean {
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
        return false
    }
    return rect.bottom > 0 && rect.top < vh && rect.right > 0 && rect.left < vw
}

function normalizeInline(raw: string): string {
    return raw.replace(/\s+/g, ' ').trim()
}

function hasBlockChild(el: Element): boolean {
    for (const child of Array.from(el.children)) {
        if (BLOCK_TAGS.has(child.tagName)) {
            return true
        }
    }
    return false
}

/** 采集指定文档（主文档或同源微应用 iframe）当前视口内的可见正文 */
export function extractVisibleContent(doc: Document, options: {maxChars?: number} = {}): VisibleContentResult {
    const maxChars = Math.max(200, options.maxChars ?? DEFAULT_MAX_CHARS)
    const root = doc.body
    if (!root) {
        return {text: '', truncated: false}
    }

    const useViewport = hasLayoutMetrics(doc)
    const vw = doc.defaultView?.innerWidth ?? 0
    const vh = doc.defaultView?.innerHeight ?? 0

    const lines: string[] = []
    let totalLen = 0
    let truncated = false

    function pushLine(line: string): boolean {
        const trimmed = line.trim()
        if (!trimmed) {
            return true
        }
        // 避免相邻完全相同的文本重复噪音
        if (lines.length > 0 && lines[lines.length - 1] === trimmed) {
            return true
        }
        const nextLen = totalLen + (lines.length > 0 ? 1 : 0) + trimmed.length
        if (nextLen > maxChars) {
            const remain = maxChars - totalLen - (lines.length > 0 ? 1 : 0)
            if (remain > 20) {
                lines.push(trimmed.slice(0, remain))
            }
            truncated = true
            return false
        }
        lines.push(trimmed)
        totalLen = nextLen
        return true
    }

    function walk(el: Element): boolean {
        if (isSkippedElement(el)) {
            return true
        }
        const tag = el.tagName

        // 表格行作为一个整体提取，避免每个单元格拆行
        if (tag === 'TR') {
            if (useViewport && !intersectsViewport(el, vw, vh)) {
                return true
            }
            const cells = Array.from(el.children)
                .filter(c => (c.tagName === 'TD' || c.tagName === 'TH') && !isSkippedElement(c))
                .map(c => normalizeInline(c.textContent ?? ''))
            if (cells.some(Boolean)) {
                return pushLine(cells.join(' | '))
            }
            return true
        }

        // 标题保留 Markdown 层级前缀
        if (tag in HEADING_LEVEL) {
            if (useViewport && !intersectsViewport(el, vw, vh)) {
                return true
            }
            const t = normalizeInline(el.textContent ?? '')
            return t ? pushLine(`${'#'.repeat(HEADING_LEVEL[tag]!)} ${t}`) : true
        }

        // 代码块保留换行结构
        if (tag === 'PRE') {
            if (useViewport && !intersectsViewport(el, vw, vh)) {
                return true
            }
            const t = (el.textContent ?? '').trim()
            return t ? pushLine(t) : true
        }

        // 叶子列表项
        if (tag === 'LI' && !hasBlockChild(el)) {
            if (useViewport && !intersectsViewport(el, vw, vh)) {
                return true
            }
            const t = normalizeInline(el.textContent ?? '')
            return t ? pushLine(`- ${t}`) : true
        }

        // 叶子块级元素（如 p / blockquote / 无块级子元素的 div）
        if (BLOCK_TAGS.has(tag) && !hasBlockChild(el)) {
            if (useViewport && !intersectsViewport(el, vw, vh)) {
                return true
            }
            const t = normalizeInline(el.textContent ?? '')
            return t ? pushLine(t) : true
        }

        // 容器元素：若有直接文本节点，先收集；再递归可见子元素
        let directText = ''
        for (const child of Array.from(el.childNodes)) {
            if (child.nodeType === 3) {
                directText += child.textContent ?? ''
            } else if (child.nodeType === 1) {
                const sub = child as Element
                if (!BLOCK_TAGS.has(sub.tagName) && !isSkippedElement(sub)) {
                    directText += ' ' + (sub.textContent ?? '')
                }
            }
        }
        const cleanedDirect = normalizeInline(directText)
        if (cleanedDirect && (!useViewport || intersectsViewport(el, vw, vh))) {
            if (!pushLine(cleanedDirect)) {
                return false
            }
        }

        for (const child of Array.from(el.children)) {
            if (!BLOCK_TAGS.has(child.tagName)) {
                continue
            }
            if (!walk(child)) {
                return false
            }
        }
        return true
    }

    walk(root)
    return {
        text: lines.join('\n'),
        truncated,
    }
}

/** 读取指定文档内的当前选中文本（排除 AI 浮窗自身 DOM；主文档同时回退至通用选区缓存） */
export function extractDocumentSelection(doc: Document): {text: string, chars: number} | null {
    const sel = doc.defaultView?.getSelection?.()
    if (sel && sel.rangeCount > 0) {
        const anchorEl = sel.anchorNode?.nodeType === 1 ? (sel.anchorNode as Element) : sel.anchorNode?.parentElement
        const focusEl = sel.focusNode?.nodeType === 1 ? (sel.focusNode as Element) : sel.focusNode?.parentElement
        if (!anchorEl?.closest?.('[data-ai-assistant-ui]') && !focusEl?.closest?.('[data-ai-assistant-ui]')) {
            const raw = sel.toString().trim()
            if (raw) {
                const chars = raw.length
                return {text: chars > MAX_SELECTION_CHARS ? raw.slice(0, MAX_SELECTION_CHARS) : raw, chars}
            }
        }
    }
    if (typeof document !== 'undefined' && doc === document) {
        return activeDocumentSelection()
    }
    return null
}
