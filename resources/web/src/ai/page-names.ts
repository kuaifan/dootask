/**
 * AI 助手页面标签用的对象名称：不在各领域 store 里的对象（汇报、任务附件、消息文件），页面加载到后登记
 * - 键与页面上下文的 key 相同（如 report:12）
 */
import {reactive} from 'vue'

const names = reactive(new Map<string, string>())

export function setPageName(key: string, name: string | undefined): void {
    if (name) {
        names.set(key, name)
    }
}

export function pageName(key: string): string {
    return names.get(key) ?? ''
}
