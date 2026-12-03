/**
 * 禁止写死颜色：颜色一律用 tokens.css 里的语义 token（Tailwind 工具类或 var(--color-*)）
 * - TS / Vue 脚本与模板：字符串里的 #hex、rgb()/hsl() 等颜色函数（含 Tailwind 任意值 bg-[#fff]），以及被清空的 Tailwind 默认调色板类名（bg-black、text-white、bg-gray-500 等）
 * - Vue 的 <style> 块、CSS 文件：#hex、rgb()/hsl() 等颜色函数（tokens.css 本身除外，在 eslint.config.mjs 里排除）
 * 业务数据里确实需要的颜色（如任务颜色预设），集中在一个常量文件里，并在文件头部关闭本规则
 */

const COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![0-9a-z_-])|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i
const TAILWIND_PALETTE = /(?<![a-z0-9_-])(?:bg|text|border|border-[trblxyse]|outline|ring|fill|stroke|divide|caret|accent|decoration|placeholder|from|via|to)-(?:black|white|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})(?:\/(?:\d+|\[[^\]]+\]))?(?![a-z0-9_-])/
const MESSAGE = '不要写死颜色「{{value}}」，改用 tokens.css 里的语义 token'
const PALETTE_MESSAGE = 'Tailwind 默认色板已清空，「{{value}}」不会生效，改用 tokens.css 里的语义 token'

/** 扫描一段文本，返回第一个匹配的位置 */
function findNext(pattern, text) {
    const match = pattern.exec(text)
    return match ? {index: match.index, value: match[0]} : null
}

/** 去掉 CSS 注释，保持长度不变以便定位 */
function stripCssComments(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, ' '))
}

/** 逐个报告一段文本里的颜色，offset 是这段文本在整个文件里的起点 */
function reportAll(context, text, offset, {checkPalette = false} = {}) {
    const source = context.sourceCode
    const checks = checkPalette ? [[COLOR, MESSAGE], [TAILWIND_PALETTE, PALETTE_MESSAGE]] : [[COLOR, MESSAGE]]
    for (const [pattern, message] of checks) {
        let rest = text
        let base = offset
        for (let found = findNext(pattern, rest); found; found = findNext(pattern, rest)) {
            const start = base + found.index
            context.report({
                loc: {start: source.getLocFromIndex(start), end: source.getLocFromIndex(start + found.value.length)},
                message,
                data: {value: found.value},
            })
            base = start + found.value.length
            rest = text.slice(base - offset)
        }
    }
}

const scriptRule = {
    meta: {type: 'problem', schema: []},
    create(context) {
        const source = context.sourceCode
        const checkNode = node => {
            const [start, end] = node.range
            reportAll(context, source.text.slice(start, end), start, {checkPalette: true})
        }
        const scriptVisitor = {
            Literal(node) {
                if (typeof node.value === 'string') {
                    checkNode(node)
                }
            },
            TemplateElement: checkNode,
        }
        if (!context.filename.endsWith('.vue')) {
            return scriptVisitor
        }
        // .vue：模板里的静态属性值，以及 <style> 块（ESLint 不解析 style，按文本扫描）
        const styleBlocks = /<style\b[^>]*>([\s\S]*?)<\/style>/g
        for (const match of source.text.matchAll(styleBlocks)) {
            const offset = match.index + match[0].indexOf('>') + 1
            reportAll(context, stripCssComments(match[1]), offset)
        }
        return source.parserServices.defineTemplateBodyVisitor(
            {VLiteral: checkNode, ...scriptVisitor},
            scriptVisitor,
        )
    },
}

const cssRule = {
    meta: {type: 'problem', schema: [], language: 'css'},
    create(context) {
        return {
            StyleSheet() {
                reportAll(context, stripCssComments(context.sourceCode.text), 0)
            },
        }
    },
}

export default {
    rules: {
        'no-hardcoded-color': scriptRule,
        'no-hardcoded-color-css': cssRule,
    },
}
