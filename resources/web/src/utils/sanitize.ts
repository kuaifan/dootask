/**
 * 前端 HTML 安全净化工具（基于浏览器原生 DOMParser 的真实 DOM 树白名单净化）
 * - 彻底防御聊天富文本、Markdown、SSE 流式内容中的 XSS 与 mXSS（不依赖脆弱正则）
 * - 完整保留合法业务能力：富文本排版、@提及、任务/文件/汇报/OKR 胶囊、表情包、图片尺寸、
 *   待办清单、微应用卡片（.open-micro-app）、机器人快捷指令、KaTeX 公式、highlight.js 高亮、任务列表复选框等
 */

const MATHML_NS = 'http://www.w3.org/1998/Math/MathML'
const SVG_NS = 'http://www.w3.org/2000/svg'

const DEFAULT_SCHEMES = ['http', 'https', 'mailto', 'tel', 'dootask'] as const

/** ASCII 控制字符（含 NUL、Tab、CR、LF 等，浏览器解析 URL 时常会忽略这些字符导致协议绕过） */
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/
const STRIP_WS_CONTROL_RE = /[\u0000-\u0020\u007F]+/g

/** 图片 src 额外允许的安全位图 data URL（严格禁止 data:image/svg+xml 与 data:text/html） */
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=\s]+$/i

/** 永远整棵删除（含子节点）的危险或非安全展示标签 */
const DROP_CONTENT_TAGS = new Set([
    'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
    'form', 'link', 'meta', 'base', 'noscript', 'template', 'textarea', 'title',
    'xmp', 'noembed', 'noframes', 'plaintext', 'head', 'portal', 'svg',
    'mglyph', 'malignmark', 'annotation-xml', 'maction', 'foreignobject',
    'animate', 'animatemotion', 'animatetransform', 'set', 'use', 'handler', 'listener',
    'audio', 'video', 'source', 'track', 'canvas', 'button', 'select', 'option', 'optgroup',
    'fieldset', 'legend', 'datalist', 'output', 'dialog', 'marquee', 'bgsound', 'keygen',
    'menuitem', 'param', 'picture', 'slot',
])

/** 聊天富文本与 Markdown 共用的 HTML 白名单标签 */
const BASE_HTML_TAGS = new Set([
    'p', 'br', 'div', 'span', 'hr', 'blockquote', 'pre', 'code',
    'ol', 'ul', 'li', 'dl', 'dt', 'dd',
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'strong', 'b', 'em', 'i', 'u', 's', 'del', 'strike', 'ins', 'mark', 'small', 'sub', 'sup',
    'abbr', 'kbd', 'samp', 'var', 'q', 'cite', 'dfn', 'time', 'tt', 'wbr', 'ruby', 'rt', 'rp', 'bdi', 'bdo',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
    'figure', 'figcaption', 'section', 'article', 'aside', 'header', 'footer', 'nav', 'main', 'address',
    'a', 'img',
])

/** Markdown 模式额外允许的 HTML 标签（input 仅限 checkbox，单独校验） */
const MARKDOWN_HTML_TAGS = new Set([
    ...BASE_HTML_TAGS,
    'details', 'summary', 'tool-use', 'label',
])

/** Markdown 模式 KaTeX 允许的纯 MathML 标签（明确排除 mglyph/malignmark/annotation-xml/maction 防 mXSS） */
const MATHML_TAGS = new Set([
    'math', 'semantics', 'mrow', 'mi', 'mo', 'mn', 'ms', 'mtext', 'mspace',
    'mfrac', 'msqrt', 'mroot', 'msub', 'msup', 'msubsup', 'munder', 'mover', 'munderover',
    'mtable', 'mtr', 'mtd', 'mstyle', 'mpadded', 'mphantom', 'mfenced', 'menclose',
    'mmultiscripts', 'mprescripts', 'none', 'annotation',
])

/** MathML 内部只允许保留纯文本的叶节点（阻断 <math><mtext><table>... mXSS） */
const MATHML_TEXT_ONLY_TAGS = new Set(['mtext', 'annotation'])

/** MathML 允许的属性白名单 */
const MATHML_ATTRS = new Set([
    'class', 'display', 'xmlns', 'encoding', 'mathvariant', 'stretchy', 'symmetric',
    'maxsize', 'minsize', 'lspace', 'rspace', 'fence', 'separator', 'accent',
    'movablelimits', 'largeop', 'form', 'linethickness', 'columnalign', 'rowalign',
    'columnspacing', 'rowspacing', 'displaystyle', 'scriptlevel', 'width', 'height',
    'depth', 'voffset', 'open', 'close', 'separators', 'notation', 'aria-hidden',
])

/** KaTeX 根号/拉伸符号内部纯几何 SVG 白名单 */
const KATEX_SVG_TAGS = new Set(['svg', 'path', 'line', 'rect', 'g'])
const KATEX_SVG_ATTRS = new Set([
    'xmlns', 'width', 'height', 'viewbox', 'preserveaspectratio', 'style',
    'd', 'x1', 'y1', 'x2', 'y2', 'x', 'y', 'stroke', 'stroke-width', 'fill',
])

/** 所有白名单 HTML 标签允许的全局与业务属性 */
const GLOBAL_ATTRS = new Set([
    'class', 'title', 'dir', 'lang', 'style', 'aria-hidden', 'aria-label',
    'data-id', 'data-label', 'data-value', 'data-denotation-char',
    'data-type', 'data-checked', 'data-list',
    'data-asset', 'data-name', 'data-quick-key',
    'data-src', 'data-width', 'data-height', 'data-failed-src',
    'data-app-id', 'data-app-key', 'data-app-query',
    'data-lang', 'data-language',
])

/** 按标签特化的允许属性 */
const TAG_ATTRS: Record<string, Set<string>> = {
    a: new Set(['href', 'target', 'rel']),
    img: new Set(['src', 'alt', 'width', 'height', 'original-width', 'original-height', 'loading']),
    ol: new Set(['start', 'type', 'reversed']),
    li: new Set(['value']),
    th: new Set(['colspan', 'rowspan', 'align', 'valign']),
    td: new Set(['colspan', 'rowspan', 'align', 'valign']),
    col: new Set(['span']),
    colgroup: new Set(['span']),
    details: new Set(['open']),
}

/** 内联 style 允许的安全 CSS 属性白名单（覆盖图片尺寸、文本对齐与 KaTeX 定位/颜色） */
const ALLOWED_STYLE_PROPS = new Set([
    'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height',
    'top', 'bottom', 'left', 'right',
    'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'vertical-align', 'text-align', 'line-height',
    'font-size', 'font-weight', 'font-style', 'text-decoration',
    'color', 'background-color',
    'border-width', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
    'border-style', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
    'border-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
    'position',
])

const BORDER_STYLE_PROPS = new Set([
    'border-style', 'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
])

const BORDER_COLOR_PROPS = new Set([
    'border-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
])

const BORDER_STYLE_TOKEN_RE = /^(?:none|hidden|dotted|dashed|solid|double|groove|ridge|inset|outset|inherit|initial|unset)$/i

const SAFE_COLOR_SINGLE_RE = /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]{3,24}|(?:rgba?|hsla?)\(\s*(?:(?:\d+(?:\.\d+)?|\.\d+)%?(?:deg|rad|grad|turn)?)(?:[\s,/]+(?:(?:\d+(?:\.\d+)?|\.\d+)%?)){2,3}\s*\))$/i

/** 危险 CSS 值特征（反斜杠转义、expression、url、data、引号、注释、大括号等） */
const DANGEROUS_STYLE_VALUE_RE = /[\\{}<>"']|\/\*|\*\/|expression|javascript|vbscript|behavior|-moz-binding|@import|url\s*\(|image-set\s*\(|src\s*\(|data:/i

export interface SafeUrlOptions {
    /** 是否允许安全位图 data:image/(png|jpeg|jpg|gif|webp);base64,...（仅用于 img src） */
    allowDataImage?: boolean
    /** 允许的协议名（小写，不含冒号） */
    allowedSchemes?: readonly string[]
}

export interface SanitizeHtmlOptions {
    /** Markdown 模式：允许 KaTeX MathML、KaTeX 根号纯几何 SVG、checkbox、details/summary、tool-use 等 */
    markdown?: boolean
    /** 允许的 URL 协议（默认 http/https/mailto/tel/dootask） */
    allowedSchemes?: readonly string[]
}

/** 校验链接或图片地址是否安全 */
export function isSafeUrl(raw: string, options: SafeUrlOptions = {}): boolean {
    const trimmed = raw.trim()
    if (!trimmed) {
        return false
    }
    // 拒绝任何 ASCII 控制字符，阻断 java\tscript: / \x01javascript: 等绕过
    if (CONTROL_CHAR_RE.test(trimmed)) {
        return false
    }
    const compact = trimmed.replace(STRIP_WS_CONTROL_RE, '')
    if (!compact || compact.startsWith('//')) {
        return false
    }
    const schemeMatch = compact.match(/^([a-z][a-z0-9+.-]*):/i)
    if (schemeMatch) {
        const scheme = schemeMatch[1]!.toLowerCase()
        if (scheme === 'data') {
            return !!options.allowDataImage && SAFE_DATA_IMAGE_RE.test(trimmed)
        }
        const allowed = options.allowedSchemes ?? DEFAULT_SCHEMES
        return allowed.includes(scheme)
    }
    // 相对路径：第一个 / ? # 之前不得含冒号（避免非标准协议解析）
    return !/^[^/?#]*:/.test(compact)
}

function isSafeBorderStyle(prop: string, value: string): boolean {
    const tokens = value.split(/\s+/)
    const maxTokens = prop === 'border-style' ? 4 : 1
    return tokens.length >= 1 && tokens.length <= maxTokens && tokens.every(token => BORDER_STYLE_TOKEN_RE.test(token))
}

function isSafeBorderColor(prop: string, value: string): boolean {
    if (prop !== 'border-color') {
        return SAFE_COLOR_SINGLE_RE.test(value)
    }
    const normalized = value.replace(/\s+/g, ' ')
    const tokens = normalized.match(/(?:rgba?|hsla?)\([^)]*\)|[^\s()]+/gi)
    return !!tokens && tokens.length >= 1 && tokens.length <= 4
        && tokens.join(' ') === normalized
        && tokens.every(token => SAFE_COLOR_SINGLE_RE.test(token))
}

/** 净化内联 style，仅保留白名单 CSS 属性与安全值 */
function sanitizeStyle(raw: string): string {
    const kept: string[] = []
    for (const part of raw.split(';')) {
        const colon = part.indexOf(':')
        if (colon === -1) {
            continue
        }
        const prop = part.slice(0, colon).trim().toLowerCase()
        const value = part.slice(colon + 1).trim()
        if (!prop || !value || !ALLOWED_STYLE_PROPS.has(prop)) {
            continue
        }
        if (DANGEROUS_STYLE_VALUE_RE.test(value)) {
            continue
        }
        if (prop === 'position' && !/^(?:relative|static)$/i.test(value)) {
            continue
        }
        if (BORDER_STYLE_PROPS.has(prop) && !isSafeBorderStyle(prop, value)) {
            continue
        }
        if (BORDER_COLOR_PROPS.has(prop) && !isSafeBorderColor(prop, value)) {
            continue
        }
        kept.push(`${prop}:${value}`)
    }
    return kept.join(';')
}

/** 校验 KaTeX 根号/拉伸符号生成的纯几何 SVG，任何不合规节点或属性一律判非法 */
function isSafeKatexSvg(svg: Element): boolean {
    const check = (el: Element): boolean => {
        const tag = el.tagName.toLowerCase()
        if (!KATEX_SVG_TAGS.has(tag)) {
            return false
        }
        for (const attr of [...el.attributes]) {
            const name = attr.name.toLowerCase()
            if (name.startsWith('on') || !KATEX_SVG_ATTRS.has(name)) {
                return false
            }
            if (name === 'xmlns' && attr.value !== SVG_NS) {
                return false
            }
            if (name === 'style') {
                const cleaned = sanitizeStyle(attr.value)
                if (cleaned) {
                    if (attr.name !== 'style') {
                        el.removeAttribute(attr.name)
                    }
                    el.setAttribute('style', cleaned)
                } else {
                    el.removeAttribute(attr.name)
                }
                continue
            }
            if ((name === 'fill' || name === 'stroke') && /url\s*\(|javascript:/i.test(attr.value)) {
                return false
            }
        }
        for (const child of [...el.childNodes]) {
            if (child.nodeType === Node.COMMENT_NODE) {
                child.remove()
            } else if (child.nodeType === Node.ELEMENT_NODE) {
                if (!check(child as Element)) {
                    return false
                }
            } else if (child.nodeType === Node.TEXT_NODE) {
                if ((child.textContent ?? '').trim() !== '') {
                    return false
                }
            } else {
                child.remove()
            }
        }
        return true
    }
    return check(svg)
}

function sanitizeMathAttributes(element: Element, tag: string): void {
    for (const attr of [...element.attributes]) {
        const name = attr.name.toLowerCase()
        const value = attr.value
        if (name.startsWith('on') || !MATHML_ATTRS.has(name)) {
            element.removeAttribute(attr.name)
            continue
        }
        if (name === 'xmlns' && (tag !== 'math' || value !== MATHML_NS)) {
            element.removeAttribute(attr.name)
        } else if (name === 'encoding' && tag !== 'annotation') {
            element.removeAttribute(attr.name)
        } else if (name === 'aria-hidden' && value !== 'true' && value !== 'false') {
            element.removeAttribute(attr.name)
        }
    }
}

function sanitizeHtmlAttributes(element: Element, tag: string, allowedSchemes?: readonly string[]): void {
    const tagAllowed = TAG_ATTRS[tag]
    for (const attr of [...element.attributes]) {
        const name = attr.name.toLowerCase()
        const value = attr.value
        if (name.startsWith('on') || (!GLOBAL_ATTRS.has(name) && !tagAllowed?.has(name))) {
            element.removeAttribute(attr.name)
            continue
        }
        switch (name) {
            case 'href':
                if (!isSafeUrl(value, {allowDataImage: false, allowedSchemes})) {
                    element.removeAttribute(attr.name)
                } else if (/^\s*dootask:\/\//i.test(value)) {
                    element.setAttribute('href', value.trim().replace(/^dootask:\/\//i, 'dootask://'))
                }
                break
            case 'src':
            case 'data-src':
                if (!isSafeUrl(value, {allowDataImage: true, allowedSchemes})) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'data-failed-src':
                if (!isSafeUrl(value, {allowDataImage: false, allowedSchemes})) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'style': {
                const cleaned = sanitizeStyle(value)
                if (cleaned) {
                    element.setAttribute('style', cleaned)
                } else {
                    element.removeAttribute(attr.name)
                }
                break
            }
            case 'target': {
                const lower = value.trim().toLowerCase()
                if (lower === '_blank' || lower === '_self') {
                    element.setAttribute('target', lower)
                } else {
                    element.removeAttribute(attr.name)
                }
                break
            }
            case 'dir':
                if (!/^(?:ltr|rtl|auto)$/i.test(value.trim())) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'loading':
                if (!/^(?:lazy|eager)$/i.test(value.trim())) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'width':
            case 'height':
                if (!/^\d+(?:px|%)?$/i.test(value.trim())) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'original-width':
            case 'original-height':
            case 'data-width':
            case 'data-height':
            case 'colspan':
            case 'rowspan':
            case 'span':
                if (!/^\d+$/.test(value.trim())) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'start':
            case 'value':
                if (!/^-?\d+$/.test(value.trim())) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'type':
                if (tag === 'ol' && !/^[1aAiI]$/.test(value.trim())) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'align':
                if (!/^(?:left|center|right|justify)$/i.test(value.trim())) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'valign':
                if (!/^(?:top|middle|bottom)$/i.test(value.trim())) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'aria-hidden':
                if (value !== 'true' && value !== 'false') {
                    element.removeAttribute(attr.name)
                }
                break
            case 'data-list':
                if (!/^(?:ordered|bullet|checked|unchecked)$/.test(value)) {
                    element.removeAttribute(attr.name)
                }
                break
            case 'data-checked':
                if (value !== 'true' && value !== 'false') {
                    element.removeAttribute(attr.name)
                }
                break
            default:
                break
        }
    }
    if (tag === 'a' && !element.hasAttribute('href')) {
        element.removeAttribute('target')
        element.removeAttribute('rel')
    }
}

function sanitizeCheckboxInput(element: Element): boolean {
    if (element.getAttribute('type')?.toLowerCase() !== 'checkbox') {
        return false
    }
    const checked = element.hasAttribute('checked')
    const className = element.getAttribute('class')
    const ariaLabel = element.getAttribute('aria-label')
    for (const attr of [...element.attributes]) {
        element.removeAttribute(attr.name)
    }
    element.setAttribute('type', 'checkbox')
    element.setAttribute('disabled', '')
    if (checked) {
        element.setAttribute('checked', '')
    }
    if (className) {
        element.setAttribute('class', className)
    }
    if (ariaLabel) {
        element.setAttribute('aria-label', ariaLabel)
    }
    element.replaceChildren()
    return true
}

interface WalkContext {
    markdown: boolean
    allowedHtmlTags: Set<string>
    allowedSchemes?: readonly string[]
    inMath: boolean
    inKatexHtml: boolean
}

function sanitizeNodeTree(parent: Node, ctx: WalkContext): void {
    for (const node of [...parent.childNodes]) {
        if (node.nodeType === Node.TEXT_NODE) {
            continue
        }
        if (node.nodeType !== Node.ELEMENT_NODE) {
            node.remove()
            continue
        }
        const element = node as Element
        const tag = element.tagName.toLowerCase()
        const isSvgNs = element.namespaceURI === SVG_NS
        const isMathNs = element.namespaceURI === MATHML_NS

        // 1. SVG 节点：仅在 Markdown 的 .katex-html 内且通过严格纯几何白名单校验时保留，其余全部整棵删除
        if (isSvgNs || tag === 'svg') {
            if (!(ctx.markdown && ctx.inKatexHtml && isSvgNs && tag === 'svg' && isSafeKatexSvg(element))) {
                element.remove()
            }
            continue
        }

        // 2. MathML 节点：仅 Markdown 模式允许严格白名单，且 mtext/annotation 强制纯文本防 mXSS
        if (isMathNs || tag === 'math' || ctx.inMath) {
            if (!ctx.markdown || !MATHML_TAGS.has(tag)) {
                element.remove()
                continue
            }
            sanitizeMathAttributes(element, tag)
            if (MATHML_TEXT_ONLY_TAGS.has(tag)) {
                for (const child of [...element.childNodes]) {
                    if (child.nodeType !== Node.TEXT_NODE) {
                        child.remove()
                    }
                }
            } else {
                sanitizeNodeTree(element, {...ctx, inMath: true})
            }
            continue
        }

        // 3. 黑名单危险容器标签：整棵删除
        if (DROP_CONTENT_TAGS.has(tag)) {
            element.remove()
            continue
        }

        // 4. input 标签：仅 Markdown 模式下允许只读 checkbox
        if (tag === 'input') {
            if (!ctx.markdown || !sanitizeCheckboxInput(element)) {
                element.remove()
            }
            continue
        }

        // 5. 未知但非危险的 HTML 标签：净化后保留其安全子节点（unwrap）
        if (!ctx.allowedHtmlTags.has(tag)) {
            sanitizeNodeTree(element, ctx)
            element.replaceWith(...element.childNodes)
            continue
        }

        // 6. 白名单 HTML 标签：清洗属性并递归净化子节点
        sanitizeHtmlAttributes(element, tag, ctx.allowedSchemes)
        if (tag === 'img' && !element.hasAttribute('src') && !element.hasAttribute('data-src')) {
            element.remove()
            continue
        }
        const nextKatexHtml = ctx.inKatexHtml || (ctx.markdown && element.classList.contains('katex-html'))
        sanitizeNodeTree(element, {...ctx, inKatexHtml: nextKatexHtml})
    }
}

function parseBody(html: string): HTMLElement {
    return new DOMParser().parseFromString(html, 'text/html').body
}

/** 净化聊天富文本或通用 HTML */
export function sanitizeHtml(html: string, options: SanitizeHtmlOptions = {}): string {
    if (!html) {
        return ''
    }
    if (!html.includes('<')) {
        return html
    }
    const markdown = !!options.markdown
    const body = parseBody(html)
    sanitizeNodeTree(body, {
        markdown,
        allowedHtmlTags: markdown ? MARKDOWN_HTML_TAGS : BASE_HTML_TAGS,
        allowedSchemes: options.allowedSchemes,
        inMath: false,
        inKatexHtml: false,
    })
    return body.innerHTML
}

/** 净化 Markdown 渲染产出的 HTML，并完成安全 DOM 收尾（图片包 .image-box、非 dootask:// 链接强制新窗口） */
export function sanitizeMarkdownHtml(html: string, options: Omit<SanitizeHtmlOptions, 'markdown'> = {}): string {
    if (!html) {
        return ''
    }
    if (!html.includes('<')) {
        return html
    }
    const body = parseBody(html)
    sanitizeNodeTree(body, {
        markdown: true,
        allowedHtmlTags: MARKDOWN_HTML_TAGS,
        allowedSchemes: options.allowedSchemes,
        inMath: false,
        inKatexHtml: false,
    })
    const doc = body.ownerDocument
    for (const img of [...body.querySelectorAll('img')]) {
        if (!img.parentElement?.classList.contains('image-box')) {
            const box = doc.createElement('div')
            box.className = 'image-box'
            img.replaceWith(box)
            box.append(img)
        }
    }
    for (const link of [...body.querySelectorAll('a')]) {
        const href = link.getAttribute('href')
        if (!href || href.toLowerCase().startsWith('dootask://')) {
            continue
        }
        link.setAttribute('target', '_blank')
        link.setAttribute('rel', 'noopener noreferrer')
    }
    return body.innerHTML
}
