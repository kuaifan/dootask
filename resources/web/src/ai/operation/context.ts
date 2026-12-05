/**
 * 页面操作的上下文：操作哪份文档、采集哪些元素、当前页能做哪些业务操作
 * - 默认操作用户眼前最前面的文档：最前的微应用是同源 iframe 时操作它里面，否则操作主文档
 *   （inline 微应用渲染在主文档里，按主界面处理）；跨源、没加载完的 iframe 不可读，由调用方降级
 * - App 的应用页是原生页（独立 WebView），主页面读不到也不该读（用户看不到主页面）：AI 助手从应用页打开期间都不可读
 * - 元素来自 ARIA 快照（Playwright ariaSnapshot 子集）：可交互元素带 ref（e1、e2…），
 *   这里只做结构化、关键词过滤和分页，ref → 元素的对应全量保留给后续元素操作
 */
import {router} from '@/app/router'
import {frontmostApp, microAppState} from '@/microapp/host'
import {useFunctionsStore} from '@/system/functions'
import {buildSnapshot} from './aria/aria-bundle'

export type OperationScope = 'auto' | 'main' | 'app'

export type UnreachableReason = 'cross_origin' | 'not_ready' | 'no_app' | 'native_page'

export interface ActiveContext {
    scope: 'main' | 'app'
    /** 最前的微应用（主界面且没有应用时为 null） */
    appName: string | null
    /** 采集时记下，元素操作前比对：不一致说明切了应用、重开或刷新过 */
    frameKey: string
    /** 不可读时为 null，原因见 reason */
    doc: Document | null
    reason?: UnreachableReason
}

export interface ElementInfo {
    ref: string
    role: string
    tag: string
    name?: string
    selector: string
    id?: string
    input_type?: string
    placeholder?: string
    value?: string
    href?: string
    checked?: boolean
    title?: string
    aria_label?: string
}

export interface PageAction {
    name: string
    description: string
    params?: Record<string, string>
}

export interface PageContext {
    page_type: string
    page_url: string
    page_title: string
    timestamp: number
    elements: ElementInfo[]
    element_count: number
    total_count: number
    offset: number
    has_more: boolean
    available_actions: PageAction[]
    ref_map?: Record<string, {role: string, name?: string}>
    /** ARIA 快照 YAML（模型主要看这个） */
    snapshot?: string
    /** 当前屏幕可视区域内用户能看到的页面正文（已排除 AI 浮窗） */
    visible_text?: string
    visible_text_truncated?: boolean
    /** 当前页面中用户划选的文本 */
    selection?: {text: string, chars: number}
    query?: string
    keyword_matched?: boolean
    vector_matched?: boolean
    frame?: {scope: 'main' | 'app', app_name: string | null, operable: boolean, reachable?: false, reason?: UnreachableReason}
    hint?: string
}

export interface ElementQuery {
    maxElements: number
    offset: number
    /** 只扫描这个容器（CSS 选择器）里的元素 */
    container?: string
    query?: string
}

export interface CollectedElements {
    elements: ElementInfo[]
    totalCount: number
    hasMore: boolean
    keywordMatched: boolean
    snapshot: string
    /** 全量 ref → 元素（不分页，元素操作可以用任意 ref） */
    refElements: Map<string, Element>
}

// ==================== 活动上下文 ====================

function appFrame(name: string): HTMLIFrameElement | null {
    return document.querySelector<HTMLIFrameElement>(`iframe[data-micro-app="${CSS.escape(name)}"]`)
}

/** App 原生 AI 助手从应用页打开时的应用入口（shared-webview/assistant 设置），没有时为空 */
let nativeApp = ''

export function nativeAppPage(): string {
    return nativeApp
}

export function setNativeAppPage(name: string): void {
    nativeApp = name
}

export function resolveActiveContext(scope: OperationScope = 'auto'): ActiveContext {
    if (nativeApp) {
        return {scope: 'app', appName: nativeApp, frameKey: '', doc: null, reason: 'native_page'}
    }
    const main: ActiveContext = {scope: 'main', appName: null, frameKey: 'main', doc: document}
    if (scope === 'main') {
        return main
    }
    const app = frontmostApp()
    if (!app) {
        return scope === 'app' ? {scope: 'app', appName: null, frameKey: '', doc: null, reason: 'no_app'} : main
    }
    const base = {scope: 'app', appName: app.name, frameKey: `app:${app.name}@${app.lastOpenAt}`} as const
    const frame = appFrame(app.name)
    if (!frame) {
        return {...base, doc: null, reason: 'not_ready'}
    }
    try {
        const doc = frame.contentDocument
        if (doc?.body && doc.body.children.length > 0) {
            return {...base, doc}
        }
        return {...base, doc: null, reason: 'not_ready'}
    } catch {
        return {...base, doc: null, reason: 'cross_origin'}
    }
}

export const UNREACHABLE_TEXT: Record<UnreachableReason, string> = {
    cross_origin: '当前应用为跨源页面，无法读取其内部元素',
    no_app: '当前没有打开任何微应用',
    not_ready: '当前应用尚未加载完成',
    native_page: '当前应用在 App 的独立页面里打开，无法读取其内部元素',
}

// ==================== 业务操作 ====================

const OPEN_TASK: PageAction = {name: 'open_task', description: '打开任务详情', params: {task_id: '任务ID'}}
const OPEN_PROJECT: PageAction = {name: 'open_project', description: '打开/切换到项目', params: {project_id: '项目ID'}}

/** 当前页能做的业务操作：关闭应用（有应用开着时）+ 本页相关 + 通用跳转 */
export function availableActions(routeName: string, hasOpenApp: boolean, calendarEnabled: boolean): PageAction[] {
    const actions: PageAction[] = hasOpenApp ? [{name: 'close_app', description: '关闭当前打开的应用窗口'}] : []
    switch (routeName) {
        case 'manage-project':
            actions.push(OPEN_TASK)
            break
        case 'manage-messenger':
        case 'manage-dialog':
            actions.push({name: 'open_dialog', description: '打开/切换对话', params: {dialog_id: '对话ID', msg_id: '(可选)跳转到指定消息'}})
            break
        case 'manage-file':
            actions.push(
                {name: 'open_folder', description: '打开文件夹', params: {folder_id: '文件夹ID'}},
                {name: 'open_file', description: '打开文件预览', params: {file_id: '文件ID'}},
            )
            break
        case 'manage-dashboard':
            actions.push(OPEN_PROJECT, OPEN_TASK)
            break
        default:
            actions.push(OPEN_PROJECT, OPEN_TASK, {name: 'open_dialog', description: '打开对话', params: {dialog_id: '对话ID'}})
    }
    actions.push(
        {name: 'navigate_to_dashboard', description: '跳转到仪表盘'},
        {name: 'navigate_to_messenger', description: '跳转到消息页面'},
        ...calendarEnabled ? [{name: 'navigate_to_calendar', description: '跳转到日历页面'}] : [],
        {name: 'navigate_to_files', description: '跳转到文件管理页面'},
    )
    return actions
}

// ==================== 元素 ====================

const TAG_ROLES: Record<string, string> = {
    button: 'button', a: 'link', textarea: 'textbox', select: 'combobox', option: 'option',
    h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
    img: 'img', nav: 'navigation', main: 'main', article: 'article', li: 'listitem', td: 'cell', th: 'columnheader',
}

const INPUT_ROLES: Record<string, string> = {
    checkbox: 'checkbox', radio: 'radio', submit: 'button', reset: 'button', button: 'button',
    search: 'searchbox', range: 'slider', number: 'spinbutton',
}

const NAME_LIMIT = 100
const VALUE_LIMIT = 50

function roleOf(el: Element): string {
    const explicit = el.getAttribute('role')
    if (explicit) {
        return explicit
    }
    const tag = el.tagName.toLowerCase()
    if (tag === 'input') {
        return INPUT_ROLES[(el as HTMLInputElement).type.toLowerCase()] ?? 'textbox'
    }
    if (TAG_ROLES[tag]) {
        return TAG_ROLES[tag]
    }
    const win = el.ownerDocument.defaultView ?? window
    return win.getComputedStyle(el).cursor === 'pointer' ? 'button' : 'generic'
}

/** 元素里看得见的文字（去掉脚本、样式、隐藏内容） */
function visibleText(el: Element): string {
    const clone = el.cloneNode(true) as Element
    clone.querySelectorAll('script, style, [hidden], [aria-hidden="true"]').forEach(node => node.remove())
    return (clone.textContent ?? '').replace(/\s+/g, ' ').trim()
}

/** 可访问名称：aria-label > aria-labelledby > label[for] > 文字 > title > placeholder > alt > 按钮 / 输入框的值 */
export function elementName(el: Element): string {
    const doc = el.ownerDocument
    const labelledBy = el.getAttribute('aria-labelledby')
    const labelFor = el.id ? doc.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null
    const field = el as Partial<HTMLInputElement & HTMLImageElement>
    const candidates = [
        () => el.getAttribute('aria-label')?.trim(),
        () => {
            const label = labelledBy ? doc.getElementById(labelledBy) : null
            return label ? visibleText(label) : ''
        },
        () => labelFor ? visibleText(labelFor) : '',
        () => visibleText(el),
        () => field.title,
        () => field.placeholder,
        () => field.alt,
        () => el.tagName === 'INPUT' || el.tagName === 'BUTTON' ? field.value : '',
    ]
    for (const candidate of candidates) {
        const value = candidate()
        if (value) {
            return value.slice(0, NAME_LIMIT)
        }
    }
    return ''
}

/** 生成定位选择器：有 id 用 id，否则最多往上 5 层拼标签、前两个稳定类名和 role / data-id / name */
export function elementSelector(el: Element): string {
    if (el.id) {
        return `#${CSS.escape(el.id)}`
    }
    const parts: string[] = []
    let current: Element | null = el
    for (let depth = 0; current && current !== el.ownerDocument.body && depth < 5; depth++) {
        let part = current.tagName.toLowerCase()
        const classes = Array.from(current.classList)
            .filter(name => !name.includes('--') && !name.includes('active') && !name.includes('hover'))
            .slice(0, 2)
        part += classes.map(name => `.${CSS.escape(name)}`).join('')
        const attr = ['role', 'data-id', 'name'].find(name => current!.hasAttribute(name))
        if (attr) {
            part += `[${attr}="${CSS.escape(current.getAttribute(attr)!)}"]`
        }
        parts.unshift(part)
        current = current.parentElement
    }
    return parts.join(' > ')
}

function elementInfo(el: Element, ref: string): ElementInfo {
    const tag = el.tagName.toLowerCase()
    const field = el as Partial<HTMLInputElement & HTMLAnchorElement>
    const name = elementName(el)
    const info: ElementInfo = {ref, role: roleOf(el), tag, selector: elementSelector(el)}
    if (name) {
        info.name = name
    }
    if (el.id) {
        info.id = el.id
    }
    if (field.type && (tag === 'input' || tag === 'button')) {
        info.input_type = field.type
    }
    if (field.placeholder) {
        info.placeholder = field.placeholder
    }
    if (field.value && (tag === 'input' || tag === 'textarea')) {
        info.value = field.value.slice(0, VALUE_LIMIT)
    }
    if (field.href && tag === 'a') {
        info.href = field.href
    }
    if (typeof field.checked === 'boolean') {
        info.checked = field.checked
    }
    if (field.title) {
        info.title = field.title
    }
    const ariaLabel = el.getAttribute('aria-label')
    if (ariaLabel) {
        info.aria_label = ariaLabel
    }
    return info
}

/** 按关键词过滤（名称、占位、aria-label、title），一个都没命中时不过滤 */
export function filterByKeyword(all: ElementInfo[], query: string): {list: ElementInfo[], matched: boolean} {
    if (!query) {
        return {list: all, matched: false}
    }
    const keyword = query.toLowerCase()
    const list = all.filter(info => [info.name, info.placeholder, info.aria_label, info.title].some(text => text?.toLowerCase().includes(keyword)))
    return list.length > 0 ? {list, matched: true} : {list: all, matched: false}
}

export function collectElements(doc: Document, {maxElements, offset, container, query = ''}: ElementQuery): CollectedElements {
    const empty: CollectedElements = {elements: [], totalCount: 0, hasMore: false, keywordMatched: false, snapshot: '', refElements: new Map()}
    const root = container ? doc.querySelector(container) : doc.body
    if (!root) {
        return empty
    }
    let snap: ReturnType<typeof buildSnapshot>
    try {
        snap = buildSnapshot(root, {mode: 'ai'})
    } catch (error) {
        console.warn('[pageOperation] snapshot', error)
        return empty
    }
    const all: ElementInfo[] = []
    for (const [ref, el] of snap.elements) {
        if (el.isConnected) {
            all.push(elementInfo(el, ref))
        }
    }
    const {list, matched} = filterByKeyword(all, query)
    const end = Math.min(offset + maxElements, list.length)
    return {
        elements: list.slice(offset, end),
        totalCount: list.length,
        hasMore: end < list.length,
        keywordMatched: matched,
        snapshot: snap.text,
        refElements: snap.elements,
    }
}

/** 页面基本信息和可做的业务操作（不含元素） */
export function basePageContext(doc: Document, offset = 0): PageContext {
    return {
        page_type: String(router.currentRoute.value.name ?? 'unknown'),
        page_url: doc.location?.href ?? window.location.href,
        page_title: doc.title,
        timestamp: Date.now(),
        elements: [],
        element_count: 0,
        total_count: 0,
        offset,
        has_more: false,
        available_actions: availableActions(
            String(router.currentRoute.value.name ?? ''),
            microAppState.apps.some(app => app.isOpen),
            useFunctionsStore().enabled('calendar'),
        ),
    }
}

export function refMapOf(elements: ElementInfo[]): Record<string, {role: string, name?: string}> {
    return Object.fromEntries(elements.map(info => [info.ref, {role: info.role, name: info.name}]))
}
