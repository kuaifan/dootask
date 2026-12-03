/**
 * 表情数据：emoji（public/js/emoji.all.js）和表情包（public/js/emoticon.all.js），首次用到时加载，全页共用一份
 * - 表情包图片在 images/emoticon/{包}/{图}；发送时用 data-asset 标明来源，后端据此识别（搜索来的为 emosearch）
 * - 快捷表情：输入内容是 1–8 个字且无空格时，按表情包名称或关键字完全匹配，每个包最多 2 个，总共最多 20 个
 */
import {shallowRef} from 'vue'
import {get} from '@/api/client'
import {originUrl} from '@/platform/url'
import {loadScript} from '@/utils/load-script'

export type EmojiCategory = 'p' | 'n' | 'd' | 's' | 'a' | 't' | 'f' | 'o'

export interface Emoji {
    name: string
    /** 表情字符 */
    text: string
    category: EmojiCategory
}

export interface Sticker {
    name: string
    src: string
    /** images/emoticon/… 或 emosearch */
    asset: string
    /** 搜索匹配用（名称 + 关键字） */
    keys?: string[]
}

export interface StickerPack {
    name: string
    path: string
    icon: string
    list: Sticker[]
}

interface RawEmoji {
    name: string
    code_decimal: string
    category: EmojiCategory
    emoji_order: string
}

interface RawPack {
    name: string
    path: string
    icon: string
    list: {name: string, key?: string, path: string}[]
}

declare global {
    interface Window {
        emojiData?: RawEmoji[]
        emoticonData?: RawPack[]
    }
}

export const emojis = shallowRef<Emoji[]>([])
export const stickerPacks = shallowRef<StickerPack[]>([])

let loading: Promise<void> | null = null

function decode(html: string): string {
    return html.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
}

export function loadEmojiData(): Promise<void> {
    loading ??= Promise.all([loadScript(originUrl('js/emoji.all.js')), loadScript(originUrl('js/emoticon.all.js'))]).then(() => {
        emojis.value = [...window.emojiData ?? []]
            .sort((a, b) => Number(a.emoji_order) - Number(b.emoji_order))
            .map(item => ({name: item.name, text: decode(item.code_decimal), category: item.category}))
        stickerPacks.value = (window.emoticonData ?? []).map(pack => ({
            name: pack.name,
            path: pack.path,
            icon: originUrl(`images/emoticon/${pack.path}/${pack.icon}`),
            list: pack.list.map(item => ({
                name: item.name,
                src: originUrl(`images/emoticon/${pack.path}/${item.path}`),
                asset: `images/emoticon/${pack.path}/${item.path}`,
                keys: [item.name, ...(item.key ? item.key.split(' ') : [])],
            })),
        }))
    }, error => {
        loading = null
        throw error
    })
    return loading
}

/** 能触发快捷表情 / 带进表情搜索的文字：1–8 个字且无空格 */
export function quickKeyword(text: string): string {
    return text && !/\s/.test(text) && [...text].length <= 8 ? text : ''
}

export function matchQuickStickers(keyword: string): Sticker[] {
    if (!keyword) {
        return []
    }
    const result: Sticker[] = []
    for (const pack of stickerPacks.value) {
        result.push(...pack.list.filter(item => item.keys?.includes(keyword)).slice(0, 2))
        if (result.length >= 20) {
            break
        }
    }
    return result.slice(0, 20)
}

export async function searchStickers(key: string): Promise<Sticker[]> {
    const {data} = await get<{list: {name: string, src: string}[]}>('dialog/sticker/search', {key})
    return data.list.map(item => ({name: item.name, src: item.src, asset: 'emosearch'}))
}

/** 表情包消息的 HTML */
export function stickerHtml(item: Sticker): string {
    const escape = (value: string) => value.replace(/[&<>"]/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[char]!)
    return `<img class="emoticon" data-asset="${escape(item.asset)}" data-name="${escape(item.name)}" src="${escape(item.src)}"/>`
}
