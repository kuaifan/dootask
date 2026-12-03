/**
 * 思维导图内容：{root: {data: {id, text}, children}, theme, template}
 * - 补全：没有根节点时建一个"默认节点"；默认主题 fresh-blue、模板 default
 * - canonicalMind：规范化 JSON 用于判断内容是否真的变了（忽略 KityMinder 自动补的 version / created 和键顺序）
 */
import type {FileContentData} from './content'

export interface MindContent {
    root: {data: {id?: string, text?: string, [key: string]: unknown}, children: unknown[]}
    theme: string
    template: string
    [key: string]: unknown
}

export function mindContent(value: FileContentData, defaultText: string): MindContent {
    const root = value['root'] as MindContent['root'] | undefined
    return {
        ...value,
        root: root && typeof root === 'object' && root.data
            ? root
            : {data: {id: Math.random().toString(36).slice(2, 14), created: Date.now(), text: defaultText}, children: []},
        theme: typeof value['theme'] === 'string' ? value['theme'] : 'fresh-blue',
        template: typeof value['template'] === 'string' ? value['template'] : 'default',
    }
}

function normalizeValue(value: unknown, depth: number, inData: boolean): unknown {
    if (Array.isArray(value)) {
        return value.map(item => normalizeValue(item, depth + 1, false))
    }
    if (!value || typeof value !== 'object') {
        return value
    }
    const source = value as Record<string, unknown>
    const result: Record<string, unknown> = {}
    for (const key of Object.keys(source).sort()) {
        if (depth === 0 && key === 'version') {
            continue
        }
        if (inData && key === 'created') {
            continue
        }
        const item = source[key]
        if (item !== undefined) {
            result[key] = normalizeValue(item, depth + 1, key === 'data')
        }
    }
    return result
}

/** 规范化导图内容字符串，用来区分真实编辑与初始化兜底 / 切换主题产生的回传 */
export function canonicalMind(value: FileContentData): string {
    return JSON.stringify(normalizeValue(value, 0, false))
}
