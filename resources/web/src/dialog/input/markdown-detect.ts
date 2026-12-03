/**
 * 发送时自动识别 Markdown：输入框里没用富文本格式（加粗、列表、引用、图片、链接、提及等），
 * 且纯文本里的 Markdown 语法权重合计 ≥ 0.3（如标题、代码块、链接各 0.3–0.4，粗体 0.2，列表 0.1）时按 md 发送
 * 与旧版规则一致
 */

const RICH_TAG = /<\/(strong|s|em|u|ol|ul|li|blockquote|pre|img|a)>/i
const MENTION_TAG = /<span[^>]+?class="mention"[^>]*?>/i

const PATTERNS: [RegExp, number][] = [
    [/^#{1,6}\s+.+$/m, 0.4],
    [/```[\s\S]*?```/, 0.4],
    [/\[[^\]]+\]\([^)]+\)/, 0.3],
    [/!\[[^\]]*\]\([^)]+\)/, 0.3],
    [/\*\*[^*\s][^*]*[^*\s]\*\*/, 0.2],
    [/__[^_\s][^_]*[^_\s]__/, 0.2],
    [/~~[^~\s][^~]*[^~\s]~~/, 0.2],
    [/`[^`\s][^`]*[^`\s]`/, 0.15],
    [/^[-*+]\s+.+$/m, 0.1],
    [/^\d+\.\s+.+$/m, 0.1],
    [/^>\s+.+$/m, 0.1],
]

/** 段落之间换行的纯文本 */
function plainText(html: string): string {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    return [...doc.body.childNodes].map(node => node.textContent ?? '').join('\n').trim()
}

export function isMarkdownFormat(html: string): boolean {
    if (!html) {
        return false
    }
    // 代码块里可能出现任何东西，先去掉再判断富文本标签
    const stripped = html.replace(/<p>/g, '\n').replace(/(^|\s+)```([\s\S]*)```/gm, '')
    if (RICH_TAG.test(stripped) || MENTION_TAG.test(stripped)) {
        return false
    }
    const text = plainText(html)
    const weight = PATTERNS.reduce((sum, [regex, value]) => sum + (regex.test(text) ? value : 0), 0)
    return weight >= 0.3
}
