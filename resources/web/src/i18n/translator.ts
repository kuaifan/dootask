/**
 * 翻译查表（纯函数，不依赖全局状态）
 *
 * 规则与后端翻译流程（language/original-web.txt、translate.json、language.php）一致：
 * - 中文原文就是 key；动态值在原文里写 (*)，按参数顺序替换
 * - 语言包里的参数化 key 写成 (%T1)（参数原样）或 (%M1)（参数也要翻译），查找时统一按 (*) 匹配
 * - 上下文键 [lower_snake_case].原文：先按完整键查，再按去掉前缀的原文查，都没有就显示原文
 * - 参数化文案不带参数时返回译文模板（参数位还原为 (*)），交给调用方自己代入（App 原生页预取文案用）
 */

export type TranslateArg = string | number | boolean | null | undefined

export type Translate = (text: string, ...args: TranslateArg[]) => string

interface Template {
    text: string
    // 需要翻译的参数序号（来自 (%Mn)）
    translatedArgs: Set<string>
}

const CONTEXT_KEY_RE = /^\[[a-z][a-z0-9_]*]\.([\s\S]+)$/
const PARAMETER_RE = /\(%[TM]\d+\)/
const PARAMETER_GLOBAL_RE = /\(%[TM](\d+)\)/g
const TRANSLATED_PARAMETER_RE = /\(%M(\d+)\)/g

export function stripContextKey(text: string): string {
    return CONTEXT_KEY_RE.exec(text)?.[1] ?? text
}

function argText(value: TranslateArg): string {
    return value === null || value === undefined ? '' : String(value)
}

/**
 * @param keys   语言包 key.js 的内容
 * @param values 当前语言包的内容，下标与 keys 对齐；空字符串表示未翻译
 */
export function createTranslator(keys: readonly string[], values: readonly string[]): Translate {
    const simple = new Map<string, string>()
    const templates = new Map<string, Template>()

    keys.forEach((key, index) => {
        const value = values[index] ?? ''
        if (PARAMETER_RE.test(key)) {
            templates.set(key.replace(PARAMETER_GLOBAL_RE, '(*)'), {
                text: value,
                translatedArgs: new Set([...key.matchAll(TRANSLATED_PARAMETER_RE)].map(match => match[1]!)),
            })
        } else if (value) {
            simple.set(key, value)
        }
    })

    const translate: Translate = (text, ...args) => {
        const fallback = stripContextKey(text)
        const lookups = fallback === text ? [text] : [text, fallback]

        if (args.length > 0) {
            for (const lookup of lookups) {
                const template = templates.get(lookup)
                if (template?.text) {
                    return template.text.replace(PARAMETER_GLOBAL_RE, (_, index: string) => {
                        const value = argText(args[Number(index) - 1])
                        return template.translatedArgs.has(index) ? translate(value) : value
                    })
                }
            }
            let next = 0
            return fallback.replace(/\(\*\)/g, () => argText(args[next++]))
        }

        for (const lookup of lookups) {
            const result = simple.get(lookup) || templates.get(lookup)?.text.replace(PARAMETER_GLOBAL_RE, '(*)')
            if (result) {
                return result
            }
        }
        return fallback
    }

    return translate
}
