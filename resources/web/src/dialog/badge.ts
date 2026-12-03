/**
 * 消息入口的组合角标：未读数、@ 数、待办数拼成一段文字
 * - 有待办：`@3·待办2`（有 @ 时）、`5·待办2`（有未读时）、`待办2`；只有 1 条待办时不写数字
 * - 没有待办：`5·@2`、`5`、`@2`
 * - 各项超过 999 显示 `999+`
 */
import {$L} from '@/i18n'

export interface MessageCounts {
    unread: number
    mention: number
    todo: number
}

const cap = (num: number) => num > 999 ? '999+' : String(num)

export function messageBadgeText({unread, mention, todo}: MessageCounts): string {
    const num = unread > 0 ? cap(unread) : ''
    const at = mention > 0 ? `@${cap(mention)}` : ''
    if (todo > 0) {
        const label = `${$L('待办')}${todo === 1 ? '' : cap(todo)}`
        return [at || num, label].filter(Boolean).join('·')
    }
    return [num, at].filter(Boolean).join('·')
}
