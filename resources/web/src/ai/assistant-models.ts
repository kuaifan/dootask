/**
 * 浮窗的模型：就是和 AI 助手私聊里的模型
 * - 能选哪些、当前是哪个由 employee/dialog 给（管理员给 AI 助手设的范围）
 * - 切换走 selectAiModel，按私聊 + 成员记在服务端，私聊里的模型快捷项跟着变
 * - 权限模式同样来自 employee/dialog，切换走 selectAiMode
 * - 生成类弹窗、AI 搜索仍用 useAiModelStore 自己的选择
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {get} from '@/api/client'
import {toastApiError} from '@/api/feedback'
import {selectAiMode, selectAiModel} from '@/dialog/ai-bot'
import {isAiMode, type AiMode, type ModePicker} from './ai-mode'
import type {ModelGroup, ModelOption} from './models'

interface DialogModel {
    type: string
    name: string
    label: string
    source?: string
}

interface DialogState {
    readonly: string
    model: DialogModel | null
    models: DialogModel[]
    mode: string
    modes: string[]
}

const optionId = (model: {type: string, name: string}) => `${model.type}:${model.name}`

/** 按来源分组（保持服务端顺序） */
export function dialogModelGroups(models: readonly DialogModel[]): ModelGroup[] {
    const groups: ModelGroup[] = []
    for (const model of models) {
        let group = groups.find(item => item.type === model.type)
        if (!group) {
            group = {type: model.type, label: model.source || model.type, defaultModel: '', options: []}
            groups.push(group)
        }
        group.options.push({id: optionId(model), type: model.type, value: model.name, label: model.label || model.name})
    }
    return groups
}

export const useAssistantModelStore = defineStore('aiAssistantModel', () => {
    const dialogId = ref(0)
    const groups = ref<ModelGroup[]>([])
    const selectedId = ref('')
    const loading = ref(false)
    const mode = ref<AiMode | ''>('')
    const modes = ref<AiMode[]>([])

    const options = computed(() => groups.value.flatMap(group => group.options))
    const selected = computed<ModelOption | null>(() => options.value.find(option => option.id === selectedId.value) ?? null)

    /** 拉取私聊的模型范围和当前选择；失败保留原来的 */
    async function load(id: number): Promise<void> {
        if (!id) {
            return
        }
        const first = id !== dialogId.value
        dialogId.value = id
        if (first) {
            loading.value = true
        }
        try {
            const {data} = await get<DialogState>('employee/dialog', {dialog_id: id})
            if (dialogId.value === id) {
                groups.value = dialogModelGroups(data.models ?? [])
                selectedId.value = data.model ? optionId(data.model) : ''
                mode.value = isAiMode(data.mode) ? data.mode : ''
                modes.value = (data.modes ?? []).filter(isAiMode)
            }
        } catch {
            // 发送时服务端按默认模型
        } finally {
            if (first) {
                loading.value = false
            }
        }
    }

    let saving: Promise<boolean> = Promise.resolve(true)

    /** 切换模型：先改选中，保存失败时改回并提示；返回是否保存成功 */
    function select(id: string): Promise<boolean> {
        const option = options.value.find(item => item.id === id)
        if (!option || !dialogId.value) {
            return Promise.resolve(false)
        }
        if (id === selectedId.value) {
            return saving
        }
        const prev = selectedId.value
        selectedId.value = id
        saving = saving.then(() => selectAiModel(dialogId.value, `${option.type}/${option.value}`)).then(() => true, error => {
            if (selectedId.value === id) {
                selectedId.value = prev
            }
            toastApiError(error)
            return false
        })
        return saving
    }

    /** 等刚切换的模型保存完（发送前用，服务端按保存的模型回复） */
    function saved(): Promise<boolean> {
        return saving
    }

    /** 浮窗里的权限选择；还没拉到时没有 */
    const modePicker = computed<ModePicker | undefined>(() => mode.value ? {current: mode.value, options: modes.value, select: selectMode} : undefined)

    /** 切换权限：先改选中，保存失败时改回并提示；返回是否保存成功 */
    function selectMode(value: AiMode): Promise<boolean> {
        const prev = mode.value
        if (!dialogId.value || !modes.value.includes(value)) {
            return Promise.resolve(false)
        }
        if (value === prev) {
            return Promise.resolve(true)
        }
        mode.value = value
        return selectAiMode(dialogId.value, value).then(() => true, error => {
            if (mode.value === value) {
                mode.value = prev
            }
            toastApiError(error)
            return false
        })
    }

    function labelOf(value: string): string {
        return options.value.find(option => option.value === value)?.label ?? value
    }

    return {groups, options, selectedId, selected, loading, modePicker, load, select, selectMode, saved, labelOf}
})
