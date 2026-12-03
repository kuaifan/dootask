/**
 * AI 员工单聊里切换模型和权限模式
 * - 能选哪些、当前是哪个都由服务端给（快捷项 ~ai-model-select 的 config），按会话 + 成员记在服务端
 * - 快捷项显示「当前模型 · 权限」，点开是「模型 | 权限」弹窗（ai/ModelModePanel.vue）；模型按来源分组，来源名作组标题
 */
import {post} from '@/api/client'
import type {AiMode} from '@/ai/ai-mode'
import type {ModelGroup} from '@/ai/models'
import {useDialogStore} from './store'

export interface AiQuickConfig {
    /** 当前模型：来源/模型名 */
    model?: string
    /** group：来源名 */
    models?: {label: string, value: string, group: string}[]
    /** 当前权限模式 */
    mode?: AiMode
    /** 能选的权限模式（不超过管理员设的最高允许） */
    modes?: AiMode[]
}

/** value 按第一个斜杠拆开（模型名里可能也有斜杠） */
export function splitAiModel(value: string): {type: string, name: string} {
    const at = value.indexOf('/')
    return at < 0 ? {type: value, name: ''} : {type: value.slice(0, at), name: value.slice(at + 1)}
}

/** 模型快捷项的文字：当前模型的名称，没有时用原文字 */
export function aiModelLabel(label: string, config?: AiQuickConfig): string {
    if (!config?.model) {
        return label
    }
    return config.models?.find(item => item.value === config.model)?.label ?? config.model
}

/** 弹窗里的模型分组：同一来源排在一起（保持服务端顺序），选项 id 就是 来源/模型名 */
export function aiModelGroups(config?: AiQuickConfig): ModelGroup[] {
    const groups: ModelGroup[] = []
    for (const {label, value, group} of config?.models ?? []) {
        let found = groups.find(item => item.type === group)
        if (!found) {
            found = {type: group, label: group, defaultModel: '', options: []}
            groups.push(found)
        }
        found.options.push({id: value, type: splitAiModel(value).type, value: splitAiModel(value).name, label})
    }
    return groups
}

/** 改快捷项里记的当前值（不用等推送，选完立刻变） */
function patchQuickConfig(dialogId: number, patch: AiQuickConfig) {
    const store = useDialogStore()
    const items = store.find(dialogId)?.quick_msgs
    if (Array.isArray(items)) {
        store.save({
            id: dialogId,
            quick_msgs: (items as {key: string, config?: AiQuickConfig}[]).map(item =>
                item.key === '~ai-model-select' ? {...item, config: {...item.config, ...patch}} : item),
        })
    }
}

export async function selectAiModel(dialogId: number, value: string): Promise<void> {
    await post('employee/model', {dialog_id: dialogId, ...splitAiModel(value)})
    patchQuickConfig(dialogId, {model: value})
}

export async function selectAiMode(dialogId: number, mode: AiMode): Promise<void> {
    await post('employee/mode', {dialog_id: dialogId, mode})
    patchQuickConfig(dialogId, {mode})
}
