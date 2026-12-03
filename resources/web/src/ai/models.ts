/**
 * AI 模型列表（assistant/models）与当前选择
 * - 浮窗与搜索回答共用这个 store，一边切换另一边跟着变（替代旧版的 aiModelChange 广播）
 * - 选择存 IDB（aiAssistant.model，值为 `${类型}:${模型}`）
 * - 默认选择：当前值 > 上次选择 > 各组默认模型 > 第一个模型
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {get} from '@/api/client'
import {idbGet, idbSet} from '@/storage/idb'

declare module '@/storage/idb' {
    interface IdbSchema {
        'aiAssistant.model': string
    }
}

/** 服务商显示名，也是分组的排列顺序 */
export const AI_BOT_NAMES: Readonly<Record<string, string>> = {
    dooai: 'Doo AI',
    openai: 'ChatGPT',
    claude: 'Claude',
    deepseek: 'DeepSeek',
    gemini: 'Gemini',
    grok: 'Grok',
    ollama: 'Ollama',
    zhipu: '智谱清言',
    qianwen: '通义千问',
    wenxin: '文心一言',
}

export interface ModelOption {
    /** `${类型}:${模型}` */
    id: string
    type: string
    value: string
    label: string
}

export interface ModelGroup {
    type: string
    label: string
    defaultModel: string
    options: ModelOption[]
}

/** 输入区的模型选择：生成类用 useAiModelStore，浮窗用 useAssistantModelStore（按私聊记住） */
export interface ModelPicker {
    groups: readonly ModelGroup[]
    selectedId: string
    selected: ModelOption | null
    loading: boolean
    select: (id: string) => void
}

/** 模型配置：JSON 数组 [{id, name, hidden}]（隐藏的不要）或旧格式 "id|name" 每行一个 */
export function modelNames(raw: unknown): {value: string, label: string}[] {
    if (typeof raw !== 'string') {
        return []
    }
    const trimmed = raw.trim()
    if (trimmed.startsWith('[')) {
        try {
            const parsed: unknown = JSON.parse(trimmed)
            if (Array.isArray(parsed)) {
                return (parsed as Record<string, unknown>[])
                    .filter(item => !item?.['hidden'])
                    .map(item => ({
                        value: String(item?.['id'] ?? item?.['value'] ?? '').trim(),
                        label: String(item?.['name'] ?? item?.['label'] ?? '').trim(),
                    }))
                    .filter(item => item.value)
                    .map(item => ({value: item.value, label: item.label || item.value}))
            }
        } catch {
            // 回退到旧格式
        }
    }
    return raw.split('\n').filter(line => line.trim()).map(line => {
        const [value = '', label = ''] = line.split('|').map(text => text.trim())
        return {value, label: label || value}
    }).filter(item => item.value)
}

/** 解析 assistant/models：`<类型>_models` 是模型列表，`<类型>_model` 是默认模型；按服务商顺序排列 */
export function parseModelGroups(data: unknown): ModelGroup[] {
    const groups: ModelGroup[] = []
    const source = data && typeof data === 'object' ? data as Record<string, unknown> : {}
    for (const key of Object.keys(source)) {
        const type = key.match(/^(.*?)_models$/)?.[1]
        if (!type) {
            continue
        }
        const list = modelNames(source[key])
        if (list.length === 0) {
            continue
        }
        groups.push({
            type,
            label: AI_BOT_NAMES[type] ?? type,
            defaultModel: String(source[`${type}_model`] ?? ''),
            options: list.map(option => ({...option, id: `${type}:${option.value}`, type})),
        })
    }
    const order = Object.keys(AI_BOT_NAMES)
    return groups.sort((a, b) => {
        const indexA = order.indexOf(a.type)
        const indexB = order.indexOf(b.type)
        if (indexA === -1 && indexB === -1) {
            return a.label.localeCompare(b.label)
        }
        if (indexA === -1 || indexB === -1) {
            return indexA === -1 ? 1 : -1
        }
        return indexA - indexB
    })
}

/** 选出要用的模型：当前值 > 上次选择 > 各组默认模型 > 第一个模型 */
export function pickModelId(groups: readonly ModelGroup[], current = '', cached = ''): string {
    const ids = new Set(groups.flatMap(group => group.options.map(option => option.id)))
    if (current && ids.has(current)) {
        return current
    }
    if (cached && ids.has(cached)) {
        return cached
    }
    for (const group of groups) {
        const match = group.defaultModel && group.options.find(option => option.value === group.defaultModel)
        if (match) {
            return match.id
        }
    }
    return groups.find(group => group.options.length > 0)?.options[0]?.id ?? ''
}

export const useAiModelStore = defineStore('aiModel', () => {
    const groups = ref<ModelGroup[]>([])
    const selectedId = ref('')
    /** 第一次加载中（之后刷新不显示加载） */
    const loading = ref(false)
    let cached: string | undefined
    let loaded = false

    const options = computed(() => groups.value.flatMap(group => group.options))
    const selected = computed(() => options.value.find(option => option.id === selectedId.value) ?? null)

    /** 拉取模型列表；失败时已有列表就继续用，没有则抛出接口错误 */
    async function load(): Promise<void> {
        const first = !loaded
        loaded = true
        if (first) {
            loading.value = true
        }
        try {
            cached ??= await idbGet('aiAssistant.model') ?? ''
            const {data} = await get('assistant/models')
            groups.value = parseModelGroups(data)
            selectedId.value = pickModelId(groups.value, selectedId.value, cached)
        } catch (error) {
            if (groups.value.length === 0) {
                loaded = false
                throw error
            }
        } finally {
            if (first) {
                loading.value = false
            }
        }
    }

    function select(id: string): void {
        if (!id || id === selectedId.value) {
            return
        }
        selectedId.value = id
        cached = id
        void idbSet('aiAssistant.model', id)
    }

    /** 模型名 → 显示名（回复下方显示用的模型） */
    function labelOf(value: string): string {
        return options.value.find(option => option.value === value)?.label ?? value
    }

    /** 模型名 → 类型（onApply 的 type） */
    function typeOf(value: string): string {
        return options.value.find(option => option.value === value)?.type ?? ''
    }

    return {groups, selectedId, selected, loading, load, select, labelOf, typeOf}
})
