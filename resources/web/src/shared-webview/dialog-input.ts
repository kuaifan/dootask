/**
 * App 原生输入栏的候选与表情面板数据（见 bridge.md 方法表 dialog.mentionSource / emojis / emoticons / stickerSearch）
 * - 候选与网页输入框同源（dialog/input/mention-source）：# 任务、~ 文件、% 报告；@ 只给群外成员（群内成员走 dialog.members）
 * - 分组之间去重，按关键词再过滤一遍（@ 由服务端按昵称、邮箱、拼音搜过，不再过滤）
 */
import {
    canMentionOutsiders,
    loadBaseTasks,
    rankOutsiders,
    searchFiles,
    searchReports,
    searchTasks,
    searchUsers,
    withOtherTasks,
    type MentionGroup,
} from '@/dialog/input/mention-source'
import {emojis, loadEmojiData, searchStickers, stickerPacks, type EmojiCategory} from '@/dialog/input/emoji-data'
import {useDialogStore} from '@/dialog/store'
import {$L} from '@/i18n'
import {requireSession} from './dialog-session'

interface NativeMentionItem {
    id: number | string
    name: string
    tip?: string
    userimg?: string
    online?: boolean
    bot?: boolean
    key?: string
}

interface NativeMentionGroup {
    label: string
    items: NativeMentionItem[]
}

const EMOJI_ORDER: EmojiCategory[] = ['p', 'n', 'd', 's', 'a', 't', 'o', 'f']

function matches(item: NativeMentionItem, query: string): boolean {
    if (!query) {
        return true
    }
    if (/^\d+$/.test(query) && String(item.id) === query) {
        return true
    }
    return item.name.toLowerCase().includes(query.toLowerCase())
}

/** 去掉前面分组已有的、不匹配的条目和空分组 */
export function finishGroups(groups: NativeMentionGroup[], query: string): NativeMentionGroup[] {
    const seen = new Set<number | string>()
    return groups
        .map(({label, items}) => ({
            label,
            items: items.filter(item => {
                if (seen.has(item.id) || !matches(item, query)) {
                    return false
                }
                seen.add(item.id)
                return true
            }),
        }))
        .filter(group => group.items.length > 0)
}

function toNative(groups: MentionGroup[]): NativeMentionGroup[] {
    return groups.map(group => ({
        label: group.title ?? '',
        items: group.items.map(item => ({id: item.id, name: item.label, ...(item.tip ? {tip: item.tip} : {})})),
    }))
}

/** 每个会话的基础任务只取一次 */
const baseTasks = new Map<string, Promise<MentionGroup[]>>()

function sessionTasks(session: string, dialogId: number): Promise<MentionGroup[]> {
    let tasks = baseTasks.get(session)
    if (!tasks) {
        tasks = loadBaseTasks({dialog: useDialogStore().find(dialogId)}).catch(error => {
            baseTasks.delete(session)
            throw error
        })
        baseTasks.set(session, tasks)
    }
    return tasks
}

export function releaseMentionCache(session: string): void {
    baseTasks.delete(session)
}

async function outsiderGroups(dialogId: number, query: string, exclude: unknown): Promise<NativeMentionGroup[]> {
    const dialog = useDialogStore().find(dialogId)
    if (!dialog || !canMentionOutsiders(dialog)) {
        return []
    }
    const ids = new Set(Array.isArray(exclude) ? exclude.map(Number) : [])
    const users = rankOutsiders(await searchUsers(query), ids)
    return [{
        label: $L('群外成员'),
        items: users.map(user => ({
            id: user.userid,
            name: user.nickname || '',
            userimg: user.userimg || '',
            online: !!user.online,
            bot: !!user.bot,
            key: `${user.nickname || ''} ${user.email || ''} ${user.pinyin || ''}`.toLowerCase(),
        })),
    }]
}

export function dialogInputHandlers() {
    return {
        'dialog.mentionSource': async ({session, char, query, exclude}: {session: string, char: string, query?: unknown, exclude?: unknown}) => {
            const {session: key, dialogId} = requireSession(session)
            const text = String(query ?? '')
            switch (char) {
                case '@':
                    return finishGroups(await outsiderGroups(dialogId, text, exclude), '')
                case '#': {
                    const base = await sessionTasks(key, dialogId)
                    return finishGroups(toNative(text ? withOtherTasks(base, await searchTasks(text)) : base), text)
                }
                case '~':
                    return finishGroups(toNative(await searchFiles(text)), text)
                case '%':
                    return finishGroups(toNative(await searchReports(text)), text)
                default:
                    return []
            }
        },
        'dialog.emojis': async () => {
            await loadEmojiData()
            return EMOJI_ORDER.map(type => ({type, emojis: emojis.value.filter(item => item.category === type).map(item => item.text)}))
        },
        'dialog.emoticons': async () => {
            await loadEmojiData()
            return stickerPacks.value.map(pack => ({
                name: pack.name,
                icon: pack.icon,
                items: pack.list.map(item => ({name: item.name, keys: item.keys?.slice(1) ?? [], asset: item.asset, src: item.src})),
            }))
        },
        'dialog.stickerSearch': async ({key}: {key: unknown}) => (await searchStickers(String(key ?? ''))).map(({name, src, asset}) => ({name, src, asset})),
    }
}
