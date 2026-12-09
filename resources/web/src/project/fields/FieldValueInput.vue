<script setup lang="ts">
/**
 * 自定义字段统一编辑控件（覆盖全部 9 种字段类型）
 * - 支持双向绑定 modelValue，同时在失焦/选择确定时抛出 commit 事件（供任务详情原地保存）
 */
import {computed} from 'vue'
import {$L} from '@/i18n'
import {tagStyle} from '@/task/tag-colors'
import type {SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import type {ProjectField} from './types'

const {field, projectId = 0, disabled = false, size = 'default'} = defineProps<{
    field: ProjectField
    /** 成员字段 scope='project' 时限定选择该项目成员（全局默认值配置时传 0） */
    projectId?: number
    disabled?: boolean
    size?: 'small' | 'default' | 'large'
}>()

const model = defineModel<unknown>()

const emit = defineEmits<{
    commit: [value: unknown]
}>()

const textModel = computed<string>({
    get: () => (model.value === null || model.value === undefined ? '' : String(model.value)),
    set: val => {
        model.value = val === '' ? null : val
    },
})

const numberModel = computed<number | null>({
    get: () => (model.value === null || model.value === undefined || model.value === '' ? null : Number(model.value)),
    set: val => {
        model.value = val === null || Number.isNaN(val) ? null : val
        emit('commit', model.value)
    },
})

const selectModel = computed<string>({
    get: () => (model.value === null || model.value === undefined ? '' : String(model.value)),
    set: val => {
        model.value = val || null
        emit('commit', model.value)
    },
})

const multiSelectModel = computed<string[]>({
    get: () => (Array.isArray(model.value) ? model.value.map(String) : []),
    set: val => {
        model.value = Array.isArray(val) ? val : []
        emit('commit', model.value)
    },
})

const dateModel = computed<string>({
    get: () => (typeof model.value === 'string' ? model.value : ''),
    set: val => {
        const next = typeof val === 'string' && val ? val : null
        model.value = next
        if (!field.config?.include_time) {
            emit('commit', next)
        }
    },
})

const userModel = computed<SelectKey[]>({
    get: () => (Array.isArray(model.value) ? model.value.map(Number).filter(id => id > 0) : []),
    set: val => {
        const ids = val.map(Number).filter(id => id > 0)
        model.value = ids.length > 0 ? ids : []
    },
})

const checkboxModel = computed<boolean>({
    get: () => model.value === true,
    set: val => {
        model.value = Boolean(val)
        emit('commit', model.value)
    },
})

const dateFormat = computed(() => (field.config?.include_time ? 'YYYY-MM-DD HH:mm' : 'YYYY-MM-DD'))
const userProjectId = computed(() => ((field.config?.scope ?? 'project') === 'project' && projectId > 0 ? projectId : 0))
const options = computed(() => field.config?.options ?? [])

function onTextBlur() {
    emit('commit', model.value)
}

function onDateOk() {
    emit('commit', model.value)
}

function onDateClear() {
    model.value = null
    emit('commit', null)
}

function onUserSubmit(keys: SelectKey[]) {
    const ids = keys.map(Number).filter(id => id > 0)
    const next = field.config?.multiple ? ids : ids.slice(0, 1)
    model.value = next
    emit('commit', next)
}
</script>

<template>
    <DooInput
        v-if="field.type === 'text'"
        v-model="textModel"
        :size
        :disabled
        :maxlength="field.config?.max_length ?? 200"
        :placeholder="field.config?.placeholder || $L('请输入')"
        :clearable="!field.is_required"
        class="[&_i]:opacity-0 hover:[&_i]:opacity-100 focus-within:[&_i]:opacity-100"
        @blur="onTextBlur"
        @keydown.enter="onTextBlur"
    />
    <DooInput
        v-else-if="field.type === 'textarea'"
        v-model="textModel"
        type="textarea"
        :rows="2"
        :autosize="{minRows: 2, maxRows: 6}"
        :disabled
        :maxlength="field.config?.max_length ?? 2000"
        :placeholder="field.config?.placeholder || $L('请输入')"
        @blur="onTextBlur"
    />
    <DooInputNumber
        v-else-if="field.type === 'number'"
        v-model="numberModel"
        :size
        :disabled
        :min="field.config?.min ?? undefined"
        :max="field.config?.max ?? undefined"
        :precision="field.config?.precision ?? 0"
        :placeholder="$L('请输入数字')"
        class="w-full"
    >
        <template v-if="field.config?.unit && field.config?.unit_position === 'prefix'" #prepend>{{ field.config.unit }}</template>
        <template v-if="field.config?.unit && field.config?.unit_position !== 'prefix'" #append>{{ field.config.unit }}</template>
    </DooInputNumber>
    <DooSelect
        v-else-if="field.type === 'select'"
        v-model="selectModel"
        :size
        :disabled
        :clearable="!field.is_required"
        :placeholder="$L('请选择')"
    >
        <DooOption v-for="opt in options" :key="opt.id" :value="opt.id" :label="opt.label">
            <span
                class="inline-flex items-center rounded px-1.5 text-[12px] leading-5"
                :style="opt.color ? tagStyle(opt.color, 0) : undefined"
            >{{ opt.label }}</span>
        </DooOption>
    </DooSelect>
    <DooSelect
        v-else-if="field.type === 'multi_select'"
        v-model="multiSelectModel"
        :size
        :disabled
        multiple
        :clearable="!field.is_required"
        :placeholder="$L('请选择')"
    >
        <DooOption v-for="opt in options" :key="opt.id" :value="opt.id" :label="opt.label">
            <span
                class="inline-flex items-center rounded px-1.5 text-[12px] leading-5"
                :style="opt.color ? tagStyle(opt.color, 0) : undefined"
            >{{ opt.label }}</span>
        </DooOption>
    </DooSelect>
    <DooDatePicker
        v-else-if="field.type === 'date'"
        v-model="dateModel"
        :size
        :disabled
        :clearable="!field.is_required"
        :type="field.config?.include_time ? 'datetime' : 'date'"
        :format="dateFormat"
        :value-format="dateFormat"
        :placeholder="$L('请选择日期')"
        @ok="onDateOk"
        @clear="onDateClear"
    />
    <UserSelect
        v-else-if="field.type === 'user'"
        :model-value="userModel"
        :multiple-max="field.config?.multiple ? 20 : 1"
        :project-id="userProjectId"
        :disabled
        :title="field.name"
        :before-submit="onUserSubmit"
    />
    <div v-else-if="field.type === 'checkbox'" class="flex h-8 items-center">
        <DooCheckbox v-model="checkboxModel" :disabled>{{ field.description || $L('是') }}</DooCheckbox>
    </div>
    <DooInput
        v-else-if="field.type === 'url'"
        v-model="textModel"
        :size
        :disabled
        :maxlength="1000"
        :placeholder="field.config?.placeholder || 'https://'"
        :clearable="!field.is_required"
        class="[&_i]:opacity-0 hover:[&_i]:opacity-100 focus-within:[&_i]:opacity-100"
        @blur="onTextBlur"
        @keydown.enter="onTextBlur"
    />
</template>
