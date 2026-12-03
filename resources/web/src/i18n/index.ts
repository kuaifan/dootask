/**
 * 国际化入口
 *
 * 用法：import {$L} from '@/i18n'，$L('共(*)条', n)
 * - 文案必须写成字符串字面量，并登记到 language/original-web.txt（npm run check:lang 校验）
 * - 禁止拼接翻译；动态值用 (*) 占位
 */
import {loadScript} from '@/utils/load-script'
import {originUrl} from '@/platform/url'
import {createTranslator, type Translate, type TranslateArg} from './translator'
import {htmlLang, languageName} from './language'

export {languageList, languageName, saveLanguage, isLanguageName, type LanguageName} from './language'

declare global {
    interface Window {
        // 语言包脚本（public/language/web/*.js）写入的数据，读取后即删除
        LANGUAGE_DATA?: Record<string, string[]>
    }
}

let translate: Translate = createTranslator([], [])

export function $L(text: string, ...args: TranslateArg[]): string {
    return translate(text, ...args)
}

/**
 * 加载当前语言包，需在挂载应用前完成
 * 加载失败时界面显示中文原文，不阻止启动
 */
export async function loadLanguage(): Promise<void> {
    document.documentElement.lang = htmlLang(languageName)
    const version = window.systemInfo.version
    await Promise.all(['key', languageName].map(name => loadScript(originUrl(`language/web/${name}.js?v=${version}`))))
    const data = window.LANGUAGE_DATA ?? {}
    delete window.LANGUAGE_DATA
    translate = createTranslator(data['key'] ?? [], data[languageName] ?? [])
}
