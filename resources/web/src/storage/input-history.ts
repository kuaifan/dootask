/**
 * 输入历史：自己发过的内容（最多 50 条，去重，最新的在最后），存 IDB（键与旧版一致）
 * - chat：聊天输入框，所有会话共用一份
 * - ai：AI 助手输入框
 * 翻看位置每个输入框各自记（cursor），翻回底部时恢复正在写的内容
 */
import {idbGet, idbSet} from './idb'

declare module './idb' {
    interface IdbSchema {
        'chat-input-history': string[]
        'aiAssistant.inputHistory': string[]
    }
}

const KEYS = {
    chat: 'chat-input-history',
    ai: 'aiAssistant.inputHistory',
} as const

const LIMIT = 50

export function createInputHistory(key: (typeof KEYS)[keyof typeof KEYS]) {
    let list: string[] = []
    let loaded: Promise<void> | null = null

    function load(): Promise<void> {
        loaded ??= idbGet(key).then(value => {
            list = Array.isArray(value) ? value.filter(item => typeof item === 'string') : []
        }, () => {
            list = []
        })
        return loaded
    }

    function push(content: string): void {
        if (!content) {
            return
        }
        // 等读完再追加，免得读出来的旧列表盖掉
        void load().then(() => {
            if (list[list.length - 1] !== content) {
                list = [...list.filter(item => item !== content), content].slice(-LIMIT)
                void idbSet(key, list).catch(() => {})
            }
        })
    }

    /** 一个输入框的翻看位置；up / down 翻不动时返回 null */
    function cursor() {
        let index = -1
        let current = ''
        void load()

        return {
            reset() {
                index = -1
                current = ''
            },
            up(value: string): string | null {
                if (list.length === 0) {
                    return null
                }
                if (index === -1) {
                    current = value
                    index = list.length
                }
                index = Math.max(0, index - 1)
                return list[index] ?? ''
            },
            down(): string | null {
                if (index === -1) {
                    return null
                }
                if (index < list.length - 1) {
                    return list[++index] ?? ''
                }
                index = -1
                return current
            },
        }
    }

    return {push, cursor}
}

export const chatInputHistory = createInputHistory(KEYS.chat)
export const aiInputHistory = createInputHistory(KEYS.ai)
