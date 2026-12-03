/**
 * 带内容打开新增汇报（AI 起草的日报 / 周报「打开修改」）
 * - 草稿暂存到 localStorage：Electron 里编辑页是独立窗口，同源窗口都能取到；取一次就删，一分钟后作废
 */
import type {ReportType} from './types'

export interface ReportDraft {
    type: ReportType
    sign: string
    title: string
    content: string
    receive: number[]
}

const KEY = 'report-edit-draft'
const TTL = 60_000

export function stashReportDraft(draft: ReportDraft): void {
    localStorage.setItem(KEY, JSON.stringify({draft, at: Date.now()}))
}

export function takeReportDraft(): ReportDraft | null {
    const raw = localStorage.getItem(KEY)
    if (!raw) {
        return null
    }
    localStorage.removeItem(KEY)
    try {
        const {draft, at} = JSON.parse(raw) as {draft: ReportDraft, at: number}
        return Date.now() - at < TTL ? draft : null
    } catch {
        return null
    }
}
