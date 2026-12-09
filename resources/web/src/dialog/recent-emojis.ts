/**
 * 最近用过的表情回应（消息菜单表情条排在默认表情前面），最多 3 个，沿用旧版的 IDB 键 cacheEmojis
 */
import {computed, ref} from 'vue'
import {onCacheRead} from '@/app/cache'
import {idbGet, idbSaveLater} from '@/storage/idb'

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheEmojis: string[]
    }
}

const MAX_RECENT = 3
const DEFAULT_EMOJIS = ['👌', '👍', '😂', '🎉', '❤️', '🥳️', '🥰', '😥', '😭']

export const recentEmojis = ref<string[]>([])

/** 消息菜单表情条：最近用过的在前，再接默认表情 */
export const quickEmojis = computed(() => [...new Set([...recentEmojis.value, ...DEFAULT_EMOJIS])])

export function rememberEmoji(symbol: string): void {
    recentEmojis.value = [symbol, ...recentEmojis.value.filter(item => item !== symbol)].slice(0, MAX_RECENT)
    idbSaveLater('cacheEmojis', recentEmojis.value)
}

onCacheRead(async () => {
    recentEmojis.value = (await idbGet('cacheEmojis') ?? []).slice(0, MAX_RECENT)
}, 'dialog')
