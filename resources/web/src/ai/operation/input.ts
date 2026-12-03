/**
 * 页面操作里的元素操作（execute_element_action）：输入、点击、选择、勾选、聚焦、滚动、悬停
 * - Electron：输入和点击走主进程的 CDP 可信输入（pageInput，isTrusted=true，组件更认），失败回退页面内合成事件
 * - 其他：页面内合成事件；输入用原生 value setter + input / change / blur，写完回读校验
 * - 错误信息以 `<code>: ` 开头（value_not_applied、unsupported_widget、not_actionable），方便模型识别
 * - 元素可能在微应用 iframe 里：事件用元素所在 window 的构造器，CDP 坐标加上 iframe 的偏移
 */
import {electronInvoke} from '@/platform/electron'
import {isElectron} from '@/platform/env'

export interface InputResult {
    success: true
    action: string
    value?: string
    checked?: boolean
    backend?: 'electron'
}

const OPTION_SELECTOR = '[role="option"], [role="gridcell"], [role="menuitemradio"], li[role]'
const CHECKABLE_SELECTOR = 'input[type="checkbox"], input[type="radio"]'

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

function fail(code: string, message: string): Error {
    return new Error(`${code}: ${message}`)
}

function windowOf(el: Element): Window & typeof globalThis {
    return (el.ownerDocument.defaultView ?? window) as Window & typeof globalThis
}

function isTextField(el: Element): el is HTMLInputElement | HTMLTextAreaElement {
    return el.matches('input, textarea')
}

/** 组件外壳 → 里面真正能写的控件 */
function writableOf(el: Element): Element {
    if (isTextField(el) || (el as HTMLElement).isContentEditable) {
        return el
    }
    return el.querySelector('input, textarea, [contenteditable="true"], [contenteditable=""]') ?? el
}

function fireChange(el: Element) {
    const win = windowOf(el)
    el.dispatchEvent(new win.InputEvent('input', {bubbles: true}))
    el.dispatchEvent(new win.Event('change', {bubbles: true}))
}

function selectContents(el: Element) {
    if (isTextField(el)) {
        el.select()
        return
    }
    const selection = windowOf(el).getSelection()
    if (selection) {
        const range = el.ownerDocument.createRange()
        range.selectNodeContents(el)
        selection.removeAllRanges()
        selection.addRange(range)
    }
}

function currentText(el: Element): string {
    return isTextField(el) ? el.value : el.textContent ?? ''
}

export function setValue(target: Element, value: string): InputResult {
    const el = writableOf(target)
    const win = windowOf(el)
    if ((el as HTMLElement).isContentEditable) {
        const editable = el as HTMLElement
        editable.focus()
        selectContents(el)
        if (!el.ownerDocument.execCommand('insertText', false, value)) {
            el.textContent = value
        }
        fireChange(el)
        if (value && !(el.textContent ?? '').includes(value)) {
            throw fail('value_not_applied', '富文本写入未生效')
        }
        return {success: true, action: 'type', value}
    }
    if (!isTextField(el)) {
        throw fail('unsupported_widget', '元素不可输入文本')
    }
    el.focus()
    // 原生 setter 绕过框架的值追踪，组件才会认为值变了
    const proto = el.tagName === 'TEXTAREA' ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    fireChange(el)
    el.dispatchEvent(new win.Event('blur', {bubbles: true}))
    if (el.value !== value) {
        throw fail('value_not_applied', '写入后回读不一致')
    }
    return {success: true, action: 'type', value}
}

function click(el: Element): InputResult {
    const node = el as HTMLElement
    node.focus()
    node.click()
    return {success: true, action: 'click'}
}

/** 原生 select 直接设值；自定义下拉点开后按文字找选项点击 */
async function selectOption(el: Element, value: string): Promise<InputResult> {
    if (el instanceof windowOf(el).HTMLSelectElement) {
        const option = Array.from(el.options).find(item => item.value === value || item.text.trim() === value)
            ?? Array.from(el.options).find(item => item.text.includes(value))
        if (!option) {
            throw fail('unsupported_widget', `原生 select 无选项 ${value}`)
        }
        el.value = option.value
        fireChange(el)
        return {success: true, action: 'select', value}
    }
    const trigger = el as HTMLElement
    trigger.click()
    await delay(180)
    const options = Array.from(el.ownerDocument.querySelectorAll<HTMLElement>(OPTION_SELECTOR)).filter(item => item.getClientRects().length > 0)
    const match = options.find(item => item.textContent?.trim() === value) ?? options.find(item => item.textContent?.includes(value))
    if (!match) {
        throw fail('unsupported_widget', `下拉未渲染匹配项 ${value}`)
    }
    match.click()
    await delay(80)
    return {success: true, action: 'select', value}
}

function checkableOf(el: Element): HTMLInputElement | null {
    return el.matches(CHECKABLE_SELECTOR) ? el as HTMLInputElement : el.querySelector<HTMLInputElement>(CHECKABLE_SELECTOR)
}

function isChecked(el: Element): boolean {
    const input = checkableOf(el)
    return input ? input.checked : el.getAttribute('aria-checked') === 'true'
}

function setChecked(el: Element, want: boolean): InputResult {
    const action = want ? 'check' : 'uncheck'
    const input = checkableOf(el)
    if (input) {
        if (input.checked !== want) {
            input.click()
        }
        return {success: true, action, checked: input.checked}
    }
    const aria = el.getAttribute('aria-checked')
    if (aria === null) {
        throw fail('unsupported_widget', '非复选/单选元素')
    }
    if ((aria === 'true') !== want) {
        (el as HTMLElement).click()
    }
    return {success: true, action}
}

async function webPerform(el: Element, action: string, value: string): Promise<InputResult> {
    switch (action) {
        case 'click':
            return click(el)
        case 'type':
        case 'fill':
            return setValue(el, value)
        case 'clear':
            return setValue(el, '')
        case 'select':
            return selectOption(el, value)
        case 'check':
            return setChecked(el, true)
        case 'uncheck':
            return setChecked(el, false)
        case 'toggle':
            return setChecked(el, !isChecked(el))
        case 'focus':
            (el as HTMLElement).focus()
            return {success: true, action}
        case 'scroll':
            el.scrollIntoView({behavior: 'smooth', block: 'center'})
            return {success: true, action}
        case 'hover': {
            const win = windowOf(el)
            el.dispatchEvent(new win.MouseEvent('mouseenter', {bubbles: true}))
            el.dispatchEvent(new win.MouseEvent('mouseover', {bubbles: true}))
            return {success: true, action}
        }
        default:
            throw fail('not_actionable', `不支持的操作: ${action}`)
    }
}

// ==================== Electron 可信输入 ====================

/** 元素中心在顶层窗口里的坐标（逐层加上所在 iframe 的位置和边框） */
export function centerInTopWindow(el: Element): {x: number, y: number} {
    const rect = el.getBoundingClientRect()
    let x = rect.left + rect.width / 2
    let y = rect.top + rect.height / 2
    let frame = el.ownerDocument.defaultView?.frameElement ?? null
    while (frame) {
        const frameRect = frame.getBoundingClientRect()
        x += frameRect.left + frame.clientLeft
        y += frameRect.top + frame.clientTop
        frame = frame.ownerDocument.defaultView?.frameElement ?? null
    }
    return {x: Math.round(x), y: Math.round(y)}
}

async function electronPerform(el: Element, action: string, value: string): Promise<InputResult | null> {
    if (action === 'type' || action === 'fill' || action === 'clear') {
        const text = action === 'clear' ? '' : value
        const target = writableOf(el) as HTMLElement
        target.focus()
        selectContents(target)
        await electronInvoke('pageInput', {op: 'insertText', text})
        if (text && !currentText(target).includes(text)) {
            throw fail('value_not_applied', '可信输入回读不一致')
        }
        return {success: true, action: 'type', value: text, backend: 'electron'}
    }
    if (action === 'click') {
        el.scrollIntoView({block: 'nearest'})
        await electronInvoke('pageInput', {op: 'click', ...centerInTopWindow(el)})
        return {success: true, action, backend: 'electron'}
    }
    return null
}

export async function performInput(el: Element, action: string, value: unknown): Promise<InputResult> {
    const text = value == null ? '' : String(value)
    if (isElectron) {
        try {
            const result = await electronPerform(el, action, text)
            if (result) {
                return result
            }
        } catch (error) {
            console.warn('[pageOperation] trusted input', error)
        }
    }
    return webPerform(el, action, text)
}
