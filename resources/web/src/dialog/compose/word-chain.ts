/**
 * 接龙名单：同一接龙（uuid）的每条消息各带一份名单，合并成完整结果（网页接龙弹窗与 App 原生会话页共用）
 * - 以这条消息的名单为底，补上其他消息里新加的条目（例子只取这条的），去掉空内容
 */
import {useMessageStore} from '../messages'
import type {DialogMessage} from '../types'

export interface ChainItem {
    id: number
    type: 'case' | 'text'
    userid: number
    text: string
}

function chainList(raw: unknown): ChainItem[] {
    return Array.isArray(raw) ? raw as ChainItem[] : []
}

export function mergedChainList(message: DialogMessage): ChainItem[] {
    const uuid = message.msg?.uuid
    const merged = chainList(message.msg?.list).map(item => ({...item}))
    const ids = new Set(merged.map(item => item.id))
    for (const other of useMessageStore().messages) {
        if (other.type !== 'word-chain' || other.msg?.uuid !== uuid) {
            continue
        }
        for (const item of chainList(other.msg?.list)) {
            if (item.type !== 'case' && !ids.has(item.id)) {
                ids.add(item.id)
                merged.push({...item})
            }
        }
    }
    return merged.filter(item => item.text?.trim())
}
