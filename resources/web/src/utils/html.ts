/**
 * HTML 文本工具
 */

/** 把 &ldquo;、&nbsp;、&#39; 等实体转回文字（不解析标签，标签原样当文字） */
export function decodeEntities(text: string): string {
    if (!text.includes('&')) {
        return text
    }
    const textarea = document.createElement('textarea')
    textarea.innerHTML = text
    return textarea.value
}

/** 转义成可放进 HTML 正文或属性值的文字 */
export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;'})[char]!)
}

/** 纯文字按行变成段落（空行为空段落） */
export function textToParagraphs(text: string): string {
    return text.split('\n').map(line => `<p>${escapeHtml(line)}</p>`).join('')
}
