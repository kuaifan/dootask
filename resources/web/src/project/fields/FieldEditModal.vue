<script setup lang="ts">
/**
 * 新建 / 编辑自定义字段弹窗（全局字段与项目专属字段共用）
 * - 支持 9 种字段类型；已有任务数据时禁止修改字段类型
 * - 单选 / 多选支持选项增删、拖拽排序与颜色选择
 * - 支持配置默认值（日期支持「无 / 当天 / 固定日期」）、必填、看板卡片显示、表格视图显示
 */
import {computed, nextTick, reactive, ref, useTemplateRef, watch} from 'vue'
import {GripVertical, Plus, Trash2} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {DEFAULT_TAG_COLOR} from '@/task/tag-colors'
import type DooInput from '@/ui/DooInput.vue'
import {useSortable} from '@/ui/sortable'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {saveProjectField} from './api'
import FieldValueInput from './FieldValueInput.vue'
import {FIELD_ICON_PRESETS, resolveFieldIcon, resolveFieldIconKey} from './icons'
import {
    FIELD_TYPES,
    fieldTypeLabel,
    type FieldConfig,
    type FieldOption,
    type FieldType,
    type ProjectField,
    type ProjectFieldDraft,
} from './types'

const {projectId} = defineProps<{
    /** 0 = 全局字段，>0 = 项目专属字段 */
    projectId: number
}>()

const emit = defineEmits<{
    saved: [field: ProjectField]
}>()

const touch = useTouch()
const nameInput = useTemplateRef<InstanceType<typeof DooInput>>('nameInput')

const visible = ref(false)
const iconPopoverOpen = ref(false)
const loading = ref(false)
const lockType = ref(false)
/** 日期默认值模式：none / today / fixed */
const dateDefaultMode = ref<'none' | 'today' | 'fixed'>('none')

const data = reactive<ProjectFieldDraft>({
    id: undefined,
    project_id: 0,
    name: '',
    type: 'text',
    description: '',
    config: {},
    default_value: null,
    is_required: false,
    show_in_card: false,
    show_in_table: true,
})

const options = ref<FieldOption[]>([])

const isSelectType = computed(() => data.type === 'select' || data.type === 'multi_select')
const currentIconKey = computed(() => resolveFieldIconKey({type: data.type, config: data.config}))
const currentIcon = computed(() => resolveFieldIcon({type: data.type, config: data.config}))
const hasCustomIcon = computed(() => !!data.config.icon)

function selectIcon(key: string) {
    data.config.icon = key
    iconPopoverOpen.value = false
}

function resetIcon() {
    delete data.config.icon
    iconPopoverOpen.value = false
}

/** 预览用虚拟字段（传给 FieldValueInput 渲染默认值录入框） */
const previewField = computed<ProjectField>(() => ({
    id: data.id ?? 0,
    project_id: projectId,
    scope: projectId === 0 ? 'global' : 'project',
    name: data.name || $L('默认值'),
    type: data.type,
    description: data.description,
    config: buildConfig(),
    default_value: null,
    is_required: false,
    show_in_card: false,
    show_in_table: false,
    sort: 0,
    userid: 0,
    enabled: true,
    readonly: false,
}))

const sortableOptions = useSortable({handle: '[data-opt-handle]'})

function randomOptionId(): string {
    return `opt_${Math.random().toString(36).slice(2, 10)}`
}

function defaultConfigFor(type: FieldType): FieldConfig {
    switch (type) {
        case 'text':
            return {max_length: 200, placeholder: ''}
        case 'textarea':
            return {max_length: 2000, placeholder: ''}
        case 'number':
            return {precision: 0, unit: '', unit_position: 'suffix', min: null, max: null}
        case 'select':
        case 'multi_select':
            return {options: []}
        case 'date':
            return {include_time: false}
        case 'user':
            return {multiple: false, scope: 'project'}
        case 'checkbox':
            return {}
        case 'url':
            return {placeholder: ''}
    }
}

function buildConfig(): FieldConfig {
    const icon = data.config.icon?.trim() || ''
    if (isSelectType.value) {
        return {
            ...(icon ? {icon} : {}),
            options: options.value.map(opt => ({id: opt.id, label: opt.label.trim(), color: opt.color || ''})),
        }
    }
    const next: FieldConfig = {...data.config}
    if (icon) {
        next.icon = icon
    } else {
        delete next.icon
    }
    return next
}

let initializing = false

watch(() => data.type, (next, prev) => {
    if (initializing || !visible.value || next === prev) {
        return
    }
    // 切换类型时重置类型专属配置与默认值（单选/多选互切时保留已有选项；显式选过的图标始终保留）
    const prevIcon = data.config.icon?.trim() || ''
    const bothSelect = (next === 'select' || next === 'multi_select') && (prev === 'select' || prev === 'multi_select')
    if (!bothSelect) {
        data.config = {
            ...defaultConfigFor(next),
            ...(prevIcon ? {icon: prevIcon} : {}),
        }
        if (next === 'select' || next === 'multi_select') {
            options.value = [{id: randomOptionId(), label: '', color: DEFAULT_TAG_COLOR}]
        }
    }
    data.default_value = next === 'multi_select' || next === 'user' ? [] : null
    dateDefaultMode.value = 'none'
})

watch(dateDefaultMode, mode => {
    if (initializing || data.type !== 'date') {
        return
    }
    if (mode === 'none') {
        data.default_value = null
    } else if (mode === 'today') {
        data.default_value = 'today'
    } else if (data.default_value === 'today') {
        data.default_value = null
    }
})

function open(field?: ProjectField) {
    initializing = true
    if (field) {
        data.id = field.id
        data.project_id = field.project_id
        data.name = field.name
        data.type = field.type
        data.description = field.description ?? ''
        data.config = {...defaultConfigFor(field.type), ...(field.config ?? {})}
        data.default_value = field.default_value === undefined
            ? null
            : Array.isArray(field.default_value)
                ? [...field.default_value]
                : field.default_value
        data.is_required = field.is_required
        data.show_in_card = field.show_in_card
        data.show_in_table = field.show_in_table
        lockType.value = !!field.has_values
        options.value = (field.config?.options ?? []).map(opt => ({
            id: opt.id || randomOptionId(),
            label: opt.label ?? '',
            color: opt.color ?? '',
        }))
        if (field.type === 'date') {
            dateDefaultMode.value = field.default_value === 'today' ? 'today' : field.default_value ? 'fixed' : 'none'
        } else {
            dateDefaultMode.value = 'none'
        }
    } else {
        data.id = undefined
        data.project_id = projectId
        data.name = ''
        data.type = 'text'
        data.description = ''
        data.config = defaultConfigFor('text')
        data.default_value = null
        data.is_required = false
        data.show_in_card = false
        data.show_in_table = true
        lockType.value = false
        options.value = []
        dateDefaultMode.value = 'none'
    }
    iconPopoverOpen.value = false
    visible.value = true
    void nextTick(() => {
        initializing = false
        if (!touch.value) {
            nameInput.value?.focus()
        }
    })
}

function addOption() {
    if (options.value.length >= 50) {
        toast.warning($L('选项数量不能超过(*)个', 50))
        return
    }
    options.value.push({id: randomOptionId(), label: '', color: DEFAULT_TAG_COLOR})
}

function removeOption(index: number) {
    const removed = options.value[index]
    options.value.splice(index, 1)
    if (!removed) {
        return
    }
    if (data.type === 'select' && data.default_value === removed.id) {
        data.default_value = null
    } else if (data.type === 'multi_select' && Array.isArray(data.default_value)) {
        data.default_value = data.default_value.filter(id => id !== removed.id)
    }
}

async function save() {
    if (loading.value) {
        return
    }
    if (!data.name.trim()) {
        toast.warning($L('请输入字段名称'))
        return
    }
    if (isSelectType.value) {
        const cleaned = options.value.filter(opt => opt.label.trim() !== '')
        if (cleaned.length === 0) {
            toast.warning($L('请至少添加一个选项'))
            return
        }
        options.value = cleaned
    }
    const payload: ProjectFieldDraft = {
        ...data,
        project_id: data.id ? data.project_id : projectId,
        name: data.name.trim(),
        description: data.description.trim(),
        config: buildConfig(),
        default_value: data.type === 'date' && dateDefaultMode.value === 'today'
            ? 'today'
            : data.type === 'date' && dateDefaultMode.value === 'none'
                ? null
                : data.default_value,
    }
    loading.value = true
    try {
        const res = await saveProjectField(payload)
        toast.success(res.msg)
        visible.value = false
        emit('saved', res.data)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

defineExpose({open})
</script>

<template>
    <DooModal v-model:open="visible" :width="560" :title="data.id ? $L('编辑自定义字段') : (projectId === 0 ? $L('新建全局字段') : $L('新建自定义字段'))">
        <DooForm :label-width="96" @submit="save">
            <DooFormItem :label="$L('字段名称')" required>
                <div class="flex w-full items-center gap-2">
                    <DooPopover v-model:open="iconPopoverOpen" class="inline-flex! shrink-0" placement="bottom-start" :width="268">
                        <button
                            v-tooltip="$L('选择图标')"
                            type="button"
                            :aria-label="$L('选择图标')"
                            class="flex h-(--control-height-md) w-(--control-height-md) shrink-0 cursor-pointer items-center justify-center rounded-(--control-radius-md) border border-transparent bg-input-bg text-[16px] text-text-2 transition-[border-color,background-color,color] duration-200 hover:border-input-border-hover hover:text-primary"
                            :class="iconPopoverOpen && 'border-input-border-focus! bg-surface! text-primary!'"
                        >
                            <DooIcon :icon="currentIcon" />
                        </button>
                        <template #content>
                            <div class="p-3">
                                <div class="mb-2 flex items-center justify-between px-0.5">
                                    <span class="text-[12px] font-medium text-text-2">{{ $L('选择图标') }}</span>
                                    <button
                                        v-if="hasCustomIcon"
                                        type="button"
                                        class="cursor-pointer text-[12px] text-primary hover:underline"
                                        @click="resetIcon"
                                    >
                                        {{ $L('恢复默认') }}
                                    </button>
                                </div>
                                <div class="grid grid-cols-6 gap-1">
                                    <button
                                        v-for="item in FIELD_ICON_PRESETS"
                                        :key="item.key"
                                        type="button"
                                        class="inline-flex size-9 cursor-pointer items-center justify-center rounded-md text-[16px] transition-colors"
                                        :class="currentIconKey === item.key
                                            ? 'bg-primary/12 text-primary ring-1 ring-primary/40'
                                            : 'text-text-2 hover:bg-fill hover:text-text'"
                                        @click="selectIcon(item.key)"
                                    >
                                        <DooIcon :icon="item.icon" />
                                    </button>
                                </div>
                            </div>
                        </template>
                    </DooPopover>
                    <DooInput ref="nameInput" v-model="data.name" class="min-w-0 flex-1" :maxlength="64" :placeholder="$L('请输入字段名称')" />
                </div>
            </DooFormItem>

            <DooFormItem :label="$L('字段类型')" required>
                <DooSelect v-model="data.type" :disabled="lockType">
                    <DooOption v-for="item in FIELD_TYPES" :key="item" :value="item" :label="fieldTypeLabel(item)" />
                </DooSelect>
                <div v-if="lockType" class="mt-1 text-[12px] text-text-3">{{ $L('该字段已有任务数据，不可修改字段类型') }}</div>
            </DooFormItem>

            <DooFormItem :label="$L('字段说明')">
                <DooInput v-model="data.description" :maxlength="255" :placeholder="$L('选填，用于提示成员如何填写')" />
            </DooFormItem>

            <!-- 单选 / 多选选项配置 -->
            <DooFormItem v-if="isSelectType" :label="$L('选项设置')" required>
                <div :ref="sortableOptions(options)" class="flex w-full flex-col gap-2">
                    <div v-for="(opt, idx) in options" :key="opt.id" class="flex items-center gap-2">
                        <span data-opt-handle class="inline-flex cursor-grab text-text-4 hover:text-text-2">
                            <DooIcon :icon="GripVertical" class="text-[16px]" />
                        </span>
                        <div class="w-16 shrink-0"><DooColorPicker v-model="opt.color" swatch-only /></div>
                        <DooInput v-model="opt.label" class="min-w-0 flex-1" :maxlength="64" :placeholder="$L('选项名称')" />
                        <DooButton type="text" size="small" :disabled="options.length <= 1" @click="removeOption(idx)">
                            <DooIcon :icon="Trash2" class="text-danger" />
                        </DooButton>
                    </div>
                </div>
                <DooButton class="mt-2" size="small" plain :icon="Plus" @click="addOption">{{ $L('添加选项') }}</DooButton>
            </DooFormItem>

            <!-- 数字配置 -->
            <template v-else-if="data.type === 'number'">
                <DooFormItem :label="$L('小数位数')">
                    <DooInputNumber v-model="data.config.precision" :min="0" :max="4" :precision="0" class="w-32" />
                </DooFormItem>
                <DooFormItem :label="$L('单位')">
                    <div class="flex w-full items-center gap-2">
                        <DooInput v-model="data.config.unit" class="flex-1" :maxlength="20" :placeholder="$L('如 h、¥、%')" />
                        <DooRadioGroup v-model="data.config.unit_position">
                            <DooRadio value="prefix">{{ $L('前缀') }}</DooRadio>
                            <DooRadio value="suffix">{{ $L('后缀') }}</DooRadio>
                        </DooRadioGroup>
                    </div>
                </DooFormItem>
                <DooFormItem :label="$L('数值范围')">
                    <div class="flex w-full items-center gap-2">
                        <DooInputNumber v-model="data.config.min" :precision="data.config.precision ?? 0" :placeholder="$L('最小值')" class="flex-1" />
                        <span class="text-text-3">~</span>
                        <DooInputNumber v-model="data.config.max" :precision="data.config.precision ?? 0" :placeholder="$L('最大值')" class="flex-1" />
                    </div>
                </DooFormItem>
            </template>

            <!-- 日期配置 -->
            <DooFormItem v-else-if="data.type === 'date'" :label="$L('日期格式')">
                <DooCheckbox v-model="data.config.include_time">{{ $L('包含具体时间（时分）') }}</DooCheckbox>
            </DooFormItem>

            <!-- 成员配置 -->
            <template v-else-if="data.type === 'user'">
                <DooFormItem :label="$L('选择方式')">
                    <DooCheckbox v-model="data.config.multiple">{{ $L('允许多选成员') }}</DooCheckbox>
                </DooFormItem>
                <DooFormItem :label="$L('成员范围')">
                    <DooRadioGroup v-model="data.config.scope">
                        <DooRadio value="project">{{ $L('仅项目成员') }}</DooRadio>
                        <DooRadio value="all">{{ $L('全部成员') }}</DooRadio>
                    </DooRadioGroup>
                </DooFormItem>
            </template>

            <!-- 文本 / 链接提示语 -->
            <DooFormItem v-else-if="data.type === 'text' || data.type === 'textarea' || data.type === 'url'" :label="$L('输入提示')">
                <DooInput v-model="data.config.placeholder" :maxlength="100" :placeholder="$L('输入框占位提示文字')" />
            </DooFormItem>

            <!-- 默认值 -->
            <DooFormItem :label="$L('默认值')">
                <div v-if="data.type === 'date'" class="flex w-full flex-col gap-2">
                    <DooRadioGroup v-model="dateDefaultMode">
                        <DooRadio value="none">{{ $L('无默认值') }}</DooRadio>
                        <DooRadio value="today">{{ $L('创建/移动当天') }}</DooRadio>
                        <DooRadio value="fixed">{{ $L('指定日期') }}</DooRadio>
                    </DooRadioGroup>
                    <FieldValueInput v-if="dateDefaultMode === 'fixed'" v-model="data.default_value" :field="previewField" :project-id="projectId" />
                </div>
                <FieldValueInput v-else v-model="data.default_value" :field="previewField" :project-id="projectId" />
            </DooFormItem>

            <DooFormItem :label="$L('规则与展示')">
                <div class="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
                    <DooCheckbox v-model="data.is_required">{{ $L('必填字段') }}</DooCheckbox>
                    <DooCheckbox v-model="data.show_in_card">{{ $L('在看板卡片展示') }}</DooCheckbox>
                    <DooCheckbox v-model="data.show_in_table">{{ $L('在表格视图展示') }}</DooCheckbox>
                </div>
            </DooFormItem>
        </DooForm>

        <template #footer>
            <DooButton @click="visible = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="save">{{ $L('保存') }}</DooButton>
        </template>
    </DooModal>
</template>
