/**
 * 输入框内容与消息 HTML 互转
 * - 发送 / 草稿用旧版 Quill 的格式（后端按它解析，旧客户端按它显示）：
 *   列表一律 `<ol><li data-list="bullet|ordered|checked|unchecked">`，引用每行一个 `<blockquote>`，列表项里不套 `<p>`
 * - 回填编辑器（编辑消息、恢复草稿）时反过来：按 data-list 拆回无序 / 有序 / 清单，相邻引用合成一个
 * 提及节点的格式由 mention.ts 自己输出和解析，这里不处理
 */

type ListKind = 'bullet' | 'ordered' | 'checked' | 'unchecked'

function parse(html: string): HTMLTemplateElement {
    const template = document.createElement('template')
    template.innerHTML = html
    return template
}

/** 段落、div 拆掉只留内容；多段之间用空格隔开，同一段里的文字与行内元素原样相连 */
function inlineHtml(nodes: Node[]): string {
    const blocks: string[] = []
    let line = ''
    for (const node of nodes) {
        if (node instanceof HTMLElement && ['P', 'DIV'].includes(node.tagName)) {
            blocks.push(line, inlineHtml([...node.childNodes]))
            line = ''
        } else if (node instanceof HTMLElement) {
            line += node.outerHTML
        } else if (node.nodeType === Node.TEXT_NODE) {
            line += node.textContent?.replace(/[&<>]/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;'})[char]!) ?? ''
        }
    }
    blocks.push(line)
    return blocks.filter(Boolean).join(' ')
}

/** 列表（含嵌套）摊平成一层 [类型, 内容] */
function flattenList(list: HTMLElement): [ListKind, string][] {
    const isTask = list.getAttribute('data-type') === 'taskList'
    const items: [ListKind, string][] = []
    for (const li of [...list.children]) {
        if (li.tagName !== 'LI') {
            continue
        }
        const kind: ListKind = isTask
            ? li.getAttribute('data-checked') === 'true' ? 'checked' : 'unchecked'
            : list.tagName === 'OL' ? 'ordered' : 'bullet'
        const nested: HTMLElement[] = []
        const content: Node[] = []
        const collect = (nodes: Node[]) => {
            for (const node of nodes) {
                if (node instanceof HTMLElement && ['UL', 'OL'].includes(node.tagName)) {
                    nested.push(node)
                } else if (node instanceof HTMLElement && node.tagName === 'LABEL') {
                    // 清单的勾选框
                } else if (node instanceof HTMLElement && node.tagName === 'DIV') {
                    collect([...node.childNodes])
                } else {
                    content.push(node)
                }
            }
        }
        collect([...li.childNodes])
        items.push([kind, inlineHtml(content)])
        nested.forEach(child => items.push(...flattenList(child)))
    }
    return items
}

/** 编辑器 HTML → 消息 HTML */
export function toMessageHtml(html: string): string {
    const root = parse(html).content
    const flattened = new Set<Element>()
    for (const list of [...root.querySelectorAll<HTMLElement>('ul, ol')]) {
        if (!root.contains(list) || list.parentElement?.closest('ul, ol')) {
            continue
        }
        const items = flattenList(list).map(([kind, content]) => `<li data-list="${kind}">${content}</li>`).join('')
        // 紧挨着的不同类型列表在 Quill 里是同一个 <ol>
        const previous = list.previousElementSibling
        if (previous && flattened.has(previous)) {
            previous.insertAdjacentHTML('beforeend', items)
            list.remove()
            continue
        }
        const ol = document.createElement('ol')
        ol.innerHTML = items
        list.replaceWith(ol)
        flattened.add(ol)
    }
    for (const quote of [...root.querySelectorAll<HTMLElement>('blockquote')]) {
        const blocks = [...quote.children].filter(child => child.tagName === 'P')
        if (blocks.length === 0) {
            continue
        }
        quote.replaceWith(...blocks.map(block => {
            const line = document.createElement('blockquote')
            line.innerHTML = block.innerHTML
            return line
        }))
    }
    const container = document.createElement('div')
    container.append(root)
    return container.innerHTML
}

/** 消息 / 草稿 HTML → 编辑器能解析的 HTML */
export function toEditorHtml(html: string): string {
    const root = parse(html).content
    root.querySelectorAll('.ql-ui').forEach(node => node.remove())
    root.querySelectorAll('img').forEach(img => {
        img.removeAttribute('width')
        img.removeAttribute('height')
    })
    // 按 data-list 拆回不同类型的列表
    for (const ol of [...root.querySelectorAll<HTMLElement>('ol, ul')]) {
        const items = [...ol.children].filter(child => child.tagName === 'LI' && child.hasAttribute('data-list'))
        if (items.length === 0) {
            continue
        }
        const groups: {kind: ListKind, items: Element[]}[] = []
        for (const li of items) {
            const kind = li.getAttribute('data-list') as ListKind
            const task = kind === 'checked' || kind === 'unchecked'
            const last = groups[groups.length - 1]
            const lastTask = last && (last.kind === 'checked' || last.kind === 'unchecked')
            if (last && (last.kind === kind || (task && lastTask))) {
                last.items.push(li)
            } else {
                groups.push({kind, items: [li]})
            }
        }
        ol.replaceWith(...groups.map(({kind, items: group}) => {
            const task = kind === 'checked' || kind === 'unchecked'
            const list = document.createElement(kind === 'ordered' ? 'ol' : 'ul')
            if (task) {
                list.setAttribute('data-type', 'taskList')
            }
            list.innerHTML = group.map(li => task
                ? `<li data-type="taskItem" data-checked="${li.getAttribute('data-list') === 'checked'}"><p>${li.innerHTML}</p></li>`
                : `<li><p>${li.innerHTML}</p></li>`).join('')
            return list
        }))
    }
    // 相邻的单行引用合成一个
    for (const quote of [...root.querySelectorAll<HTMLElement>('blockquote')]) {
        if (!root.contains(quote) || [...quote.children].some(child => child.tagName === 'P')) {
            continue
        }
        const lines = [quote]
        let next = quote.nextElementSibling
        while (next?.tagName === 'BLOCKQUOTE' && ![...next.children].some(child => child.tagName === 'P')) {
            lines.push(next as HTMLElement)
            next = next.nextElementSibling
        }
        const merged = document.createElement('blockquote')
        merged.innerHTML = lines.map(line => `<p>${line.innerHTML}</p>`).join('')
        lines.slice(1).forEach(line => line.remove())
        quote.replaceWith(merged)
    }
    const container = document.createElement('div')
    container.append(root)
    return container.innerHTML
}
