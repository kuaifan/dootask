/**
 * 会话的快捷消息（输入框上方的一排按钮，网页会话窗口与 App 原生会话页共用）
 * - ~ 开头的是 AI 机器人的指令（选模型、新会话、历史会话）；定位签到只发给 App，config 为签到点
 * - 普通快捷消息发出的是带 data-quick-key 的段落，服务端按 key 处理
 */
import type {CheckinPoint} from '@/checkin/map-picker'
import {escapeHtml} from '@/utils/html'
import type {AiQuickConfig} from './ai-bot'
import type {Dialog} from './types'

export interface QuickMsg {
    key: string
    label: string
    config?: AiQuickConfig & Partial<CheckinPoint>
}

export function quickMsgs(dialog: Dialog | undefined): QuickMsg[] {
    const items = dialog?.quick_msgs
    return Array.isArray(items) ? (items as QuickMsg[]).filter(item => !!item?.key) : []
}

export function quickMsgHtml({key, label}: QuickMsg): string {
    return `<p><span data-quick-key="${escapeHtml(key)}">${escapeHtml(label)}</span></p>`
}

/** 签到点配置完整时返回签到点 */
export function checkinPoint(config: QuickMsg['config']): CheckinPoint | null {
    if (!config?.type || !config.key || config.lng == null || config.lat == null || config.radius == null) {
        return null
    }
    const {type, key, lng, lat, radius} = config
    return {type, key, lng, lat, radius}
}
