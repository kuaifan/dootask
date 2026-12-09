/**
 * 消息翻译（dialog/msg/translation）
 * - 译文按消息 + 语言存本地，只留最近 200 条；目标语言默认界面语言，在译文标签的菜单里切换（记住选择）
 * - 重新翻译：清掉这条的译文后让服务端重新翻（force）；隐藏翻译：清掉这条的译文
 */
import {ref} from 'vue'
import {defineStore} from 'pinia'
import {get} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {onCacheRead} from '@/app/cache'
import {isLanguageName, languageList, languageName, type LanguageName} from '@/i18n'
import {idbGet, idbSaveLater} from '@/storage/idb'
import {withMessageBusy} from './message-busy'

export interface MessageTranslation {
    /** msg-消息ID（沿用旧版缓存的键） */
    key: string
    language: string
    content: string
    label: string
}

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheTranslations: MessageTranslation[]
        cacheTranslationLanguage: string
    }
}

const MAX_CACHE = 200

function cacheKey(msgId: number): string {
    return `msg-${msgId}`
}

export const useTranslationStore = defineStore('dialog-translation', () => {
    const items = ref<MessageTranslation[]>([])
    const language = ref<LanguageName>(languageName)

    function persist() {
        items.value = items.value.slice(-MAX_CACHE)
        idbSaveLater('cacheTranslations', items.value)
    }

    /** 这条消息当前目标语言的译文 */
    function find(msgId: number): MessageTranslation | undefined {
        const key = cacheKey(msgId)
        return items.value.find(item => item.key === key && item.language === language.value)
    }

    function hide(msgId: number) {
        const key = cacheKey(msgId)
        items.value = items.value.filter(item => item.key !== key)
        persist()
    }

    function setLanguage(value: LanguageName) {
        language.value = value
        idbSaveLater('cacheTranslationLanguage', value)
    }

    /** 请求译文并存下（失败抛错） */
    async function request(msgId: number, target: string, force: boolean): Promise<void> {
        const {data} = await get<{content: string, language: string}>('dialog/msg/translation', {msg_id: msgId, force: force ? 1 : 0, language: target})
        const key = cacheKey(msgId)
        const label = isLanguageName(data.language) ? languageList[data.language] : data.language
        items.value = [...items.value.filter(item => !(item.key === key && item.language === data.language)), {key, language: data.language, content: data.content, label}]
        persist()
    }

    async function translate(msgId: number, force = false): Promise<void> {
        await withMessageBusy(msgId, async () => {
            if (force) {
                hide(msgId)
            }
            try {
                await request(msgId, language.value, force)
            } catch (error) {
                toastApiError(error)
            }
        })
    }

    async function restore(): Promise<void> {
        const [list, saved] = await Promise.all([idbGet('cacheTranslations'), idbGet('cacheTranslationLanguage')])
        items.value = list ?? []
        language.value = isLanguageName(saved) ? saved : languageName
    }

    return {items, language, find, hide, setLanguage, request, translate, restore}
})

onCacheRead(() => useTranslationStore().restore(), 'dialog')
