/**
 * 会话列表的显示规则：分类、分类未读数、本地搜索匹配、时间、草稿摘要、最后发送者
 */
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import {dayjs, type Dayjs} from '@/utils/dayjs'
import {decodeEntities} from '@/utils/html'
import {dialogNum} from './rules'
import type {Dialog, DialogMessage} from './types'

/** 分类：'' 全部、mark 标注、@ 提到我 */
export type DialogCategory = '' | 'project' | 'task' | 'user' | 'group' | 'bot' | 'mark' | '@'

export const DIALOG_CATEGORIES: readonly {type: DialogCategory, name: string}[] = [
    {type: '', name: '全部'},
    {type: 'project', name: '项目'},
    {type: 'task', name: '任务'},
    {type: 'user', name: '单聊'},
    {type: 'group', name: '群聊'},
    {type: 'bot', name: '机器人'},
    {type: 'mark', name: '标注'},
    {type: '@', name: '@我'},
]

/** 会话是否属于分类（标注分类按消息列出，不按会话判断） */
export function inCategory(dialog: Dialog, type: DialogCategory): boolean {
    switch (type) {
        case '':
            return true
        case 'project':
        case 'task':
            return dialog.group_type === type
        case 'user':
            return dialog.type === 'user' && !dialog.bot
        case 'group':
            return dialog.type === 'group' && !['project', 'task'].includes(dialog.group_type ?? '')
        case 'bot':
            return !!dialog.bot
        case '@':
            return (dialog.mention ?? 0) > 0
        case 'mark':
            return false
    }
}

/** 分类导航上的未读数（标注、@我 不显示） */
export function categoryUnread(dialogs: readonly Dialog[], type: DialogCategory): number {
    if (type === 'mark' || type === '@') {
        return 0
    }
    return dialogs.reduce((sum, dialog) => inCategory(dialog, type) ? sum + dialogNum(dialog) : sum, 0)
}

/** 本地搜索：名称、拼音、最后一条消息（文本、会议 / 文件名、链接预览） */
export function matchKeyword(dialog: Dialog, keyword: string): boolean {
    const parts = [dialog.name ?? '', dialog.pinyin ?? '']
    const msg = dialog.last_msg?.msg
    if (msg) {
        switch (dialog.last_msg?.type) {
            case 'text':
                parts.push(String(msg.text ?? '').replace(/<[^>]+>/g, ''))
                break
            case 'meeting':
            case 'file':
                parts.push(String(msg.name ?? ''))
                break
            case 'preview':
                parts.push(String(msg.preview ?? ''))
                break
        }
    }
    return parts.join(' ').toLowerCase().includes(keyword.toLowerCase())
}

/** 列表右侧时间：今天 HH:mm、昨天 HH:mm、今年 MM-DD、更早 YYYY-MM-DD */
export function formatDialogTime(date: string, now: Dayjs = serverNow()): string {
    const time = dayjs(date)
    if (!time.isValid()) {
        return ''
    }
    if (time.isSame(now, 'day')) {
        return time.format('HH:mm')
    }
    if (time.isSame(now.subtract(1, 'day'), 'day')) {
        return `${$L('昨天')} ${time.format('HH:mm')}`
    }
    return time.format(time.isSame(now, 'year') ? 'MM-DD' : 'YYYY-MM-DD')
}

/** 草稿的一行文字：图片显示为 [图片]，去掉标签 */
export function draftPreview(html: string): string {
    return decodeEntities(html.replace(/<img[^>]*>/gi, `[${$L('图片')}]`).replace(/<[^>]*>/g, '')).trim()
}

/** 最后一条消息的发送者：待办完成消息（可能多人完成）取最后完成的人 */
export function lastSenderId(message: DialogMessage): number {
    if (message.type === 'todo' && message.msg?.action === 'done') {
        const done = message.msg.data as {done_userids?: number[]} | undefined
        // done_userids 倒序，第一个是最后完成的人
        if (done?.done_userids?.length) {
            return done.done_userids[0]!
        }
    }
    return message.userid
}

/** 待办数：1 不显示数字，超过 999 显示 999+ */
export function todoText(num: number): string {
    return num > 999 ? '999+' : num > 1 ? String(num) : ''
}
