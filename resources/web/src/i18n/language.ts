/**
 * 界面语言：可选列表、检测与保存
 * 切换语言需要刷新页面生效，所以一个页面生命周期内语言固定不变
 */

export const languageList = {
    'zh': '简体中文',
    'zh-CHT': '繁體中文',
    'en': 'English',
    'ko': '한국어',
    'ja': '日本語',
    'de': 'Deutsch',
    'fr': 'Français',
    'id': 'Indonesia',
    'ru': 'Русский язык',
} as const

export type LanguageName = keyof typeof languageList

// 与旧版共用同一个存储键，升级后保留用户选过的语言
const STORAGE_KEY = '__system:languageName__'

// <html lang> 用的标准语言标签
const htmlLangs: Record<LanguageName, string> = {
    'zh': 'zh-CN',
    'zh-CHT': 'zh-TW',
    'en': 'en',
    'ko': 'ko',
    'ja': 'ja',
    'de': 'de',
    'fr': 'fr',
    'id': 'id',
    'ru': 'ru',
}

export function isLanguageName(value: unknown): value is LanguageName {
    return typeof value === 'string' && Object.hasOwn(languageList, value)
}

/**
 * 没保存过语言时按浏览器语言推断，推断不出用英文
 */
export function detectLanguage(saved: string | null, browserLanguage: string): LanguageName {
    if (isLanguageName(saved)) {
        return saved
    }
    const lang = browserLanguage.toLowerCase()
    if (['zh', 'cn', 'zh-cn'].includes(lang)) {
        return 'zh'
    }
    if (['zh-tw', 'zh-tr', 'zh-hk', 'zh-cnt', 'zh-cht'].includes(lang)) {
        return 'zh-CHT'
    }
    return isLanguageName(lang) ? lang : 'en'
}

export function saveLanguage(language: LanguageName): void {
    localStorage.setItem(STORAGE_KEY, language)
}

export function htmlLang(language: LanguageName): string {
    return htmlLangs[language]
}

/**
 * 当前页面使用的语言（首次访问时把推断结果保存下来）
 */
export const languageName: LanguageName = (() => {
    const saved = localStorage.getItem(STORAGE_KEY)
    const language = detectLanguage(saved, navigator.language)
    if (saved !== language) {
        saveLanguage(language)
    }
    return language
})()
