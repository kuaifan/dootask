/**
 * 剪贴板：App 走原生（WebView 里 navigator.clipboard 常不可用），其余用 navigator.clipboard，
 * 不可用时（http 页面、旧浏览器）退回 execCommand
 */
import {appModule} from './app'
import {isApp} from './env'

function legacyCopy(text: string): void {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.select()
    const ok = document.execCommand('copy')
    textarea.remove()
    if (!ok) {
        throw new Error('copy failed')
    }
}

/** 写入剪贴板，失败时抛错 */
export async function writeClipboard(text: string): Promise<void> {
    const eeui = isApp ? appModule('eeui') : null
    if (eeui) {
        eeui.copyText(text)
        return
    }
    if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text)
        return
    }
    legacyCopy(text)
}
