<script setup lang="ts">
/**
 * 表格视图自定义字段单元格（支持全部 9 种类型的行内直接编辑，零嵌套浮层冲突）
 * - 子任务行留空；只读模式点击打开任务详情
 * - checkbox：单击直接切换保存
 * - select / multi_select：气泡内直接列出彩色选项（1 次点击即保存）
 * - date：直接复用 DooDatePicker 默认插槽作为触发器
 * - user：点击直接唤起 UserSelectModal
 * - text / textarea / number / url：气泡内直接输入，回车或点保存提交
 */
import {computed, ref, watch} from 'vue'
import {Check, PencilLine, X} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {tagStyle} from '@/task/tag-colors'
import type {Task} from '@/task/types'
import {toast} from '@/ui/toast'
import type {SelectKey} from '@/user/select/items'
import UserSelectModal from '@/user/select/UserSelectModal.vue'
import FieldValueDisplay from './FieldValueDisplay.vue'
import {satisfiesFieldRequired, taskFieldValue} from './format'
import {useProjectFieldStore} from './store'
import type {ProjectField} from './types'

const {task, field, readonly = false} = defineProps<{
    task: Task
    field: ProjectField
    readonly?: boolean
}>()

const emit = defineEmits<{
    open: []
}>()

const fieldStore = useProjectFieldStore()
const popOpen = ref(false)
const userModalOpen = ref(false)
const saving = ref(false)

const textDraft = ref('')
const numberDraft = ref<number | null>(null)
const dateDraft = ref('')

const isMainTask = computed(() => task.parent_id === 0)
const currentValue = computed(() => (isMainTask.value ? taskFieldValue(task, field.id) : null))
const options = computed(() => field.config?.options ?? [])
const dateFormat = computed(() => (field.config?.include_time ? 'YYYY-MM-DD HH:mm' : 'YYYY-MM-DD'))
const userProjectId = computed(() => ((field.config?.scope ?? 'project') === 'project' && task.project_id > 0 ? task.project_id : 0))
const currentUserIds = computed<SelectKey[]>(() => (
    Array.isArray(currentValue.value) ? currentValue.value.map(Number).filter(id => id > 0) : []
))
const selectedOptionIds = computed<string[]>(() => {
    const val = currentValue.value
    if (Array.isArray(val)) {
        return val.map(String)
    }
    return val ? [String(val)] : []
})

const popoverWidth = computed(() => {
    if (field.type === 'textarea') {
        return 300
    }
    if (field.type === 'url') {
        return 280
    }
    return 240
})

watch(currentValue, val => {
    if (field.type === 'date') {
        dateDraft.value = typeof val === 'string' ? val : ''
    }
}, {immediate: true})

watch(popOpen, opened => {
    if (!opened) {
        return
    }
    const val = currentValue.value
    if (field.type === 'number') {
        numberDraft.value = val === null || val === undefined || val === '' ? null : Number(val)
    } else if (field.type === 'text' || field.type === 'textarea' || field.type === 'url') {
        textDraft.value = val === null || val === undefined ? '' : String(val)
    }
})

function sameValue(a: unknown, b: unknown): boolean {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

async function saveValue(next: unknown, closeAfter = true): Promise<boolean> {
    if (saving.value || readonly || !isMainTask.value) {
        return false
    }
    if (!satisfiesFieldRequired(field, next)) {
        toast.warning($L('字段「(*)」为必填项', field.name))
        return false
    }
    if (sameValue(next, currentValue.value)) {
        if (closeAfter) {
            popOpen.value = false
        }
        return true
    }
    saving.value = true
    try {
        await fieldStore.updateTaskFields(task.id, {[field.id]: next ?? null})
        if (closeAfter) {
            popOpen.value = false
        }
        return true
    } catch (error) {
        alertApiError(error)
        return false
    } finally {
        saving.value = false
    }
}

function toggleCheckbox() {
    if (readonly || !isMainTask.value || saving.value) {
        return
    }
    void saveValue(currentValue.value !== true, false)
}

function pickSelectOption(optId: string) {
    if (field.type === 'select') {
        const next = selectedOptionIds.value[0] === optId && !field.is_required ? null : optId
        void saveValue(next, true)
        return
    }
    const set = new Set(selectedOptionIds.value)
    if (set.has(optId)) {
        set.delete(optId)
    } else {
        set.add(optId)
    }
    void saveValue(Array.from(set), false)
}

function clearSelect() {
    void saveValue(field.type === 'multi_select' ? [] : null, true)
}

function onDateModelUpdate(val: unknown) {
    const str = typeof val === 'string' ? val : ''
    dateDraft.value = str
    if (!field.config?.include_time) {
        void saveValue(str || null, false)
    }
}

function onDateOk() {
    void saveValue(dateDraft.value || null, false)
}

function onDateClear() {
    dateDraft.value = ''
    void saveValue(null, false)
}

async function onUserBeforeSubmit(keys: SelectKey[]) {
    const ids = keys.map(Number).filter(id => id > 0)
    const next = field.config?.multiple ? ids : ids.slice(0, 1)
    if (!satisfiesFieldRequired(field, next)) {
        toast.warning($L('字段「(*)」为必填项', field.name))
        throw new Error('required')
    }
    if (sameValue(next, currentValue.value)) {
        return
    }
    await fieldStore.updateTaskFields(task.id, {[field.id]: next})
}

function submitPopoverInput() {
    if (field.type === 'number') {
        const val = numberDraft.value === null || Number.isNaN(numberDraft.value) ? null : numberDraft.value
        void saveValue(val, true)
        return
    }
    const trimmed = textDraft.value.trim()
    void saveValue(trimmed === '' ? null : trimmed, true)
}

function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
        popOpen.value = false
    } else if (event.key === 'Enter' && field.type !== 'textarea') {
        event.preventDefault()
        submitPopoverInput()
    }
}
</script>

<template>
    <div v-if="!isMainTask" class="h-full w-full" />
    <div
        v-else-if="readonly"
        class="flex w-full min-w-0 cursor-pointer items-center overflow-hidden"
        @click="emit('open')"
    >
        <FieldValueDisplay :field :value="currentValue" compact class="min-w-0 truncate" />
    </div>
    <!-- 复选框：单击即切 -->
    <div
        v-else-if="field.type === 'checkbox'"
        class="flex min-h-[28px] w-full min-w-0 cursor-pointer items-center rounded px-1.5 transition-colors hover:bg-fill"
        :class="saving && 'pointer-events-none opacity-60'"
        @click.stop="toggleCheckbox"
    >
        <FieldValueDisplay :field :value="currentValue" compact class="min-w-0 truncate" />
    </div>
    <!-- 日期：直接用 DooDatePicker 默认插槽 -->
    <DooDatePicker
        v-else-if="field.type === 'date'"
        :model-value="dateDraft"
        :type="field.config?.include_time ? 'datetime' : 'date'"
        :format="dateFormat"
        :value-format="dateFormat"
        :clearable="!field.is_required"
        :disabled="saving"
        placement="bottom-start"
        class="w-full min-w-0"
        @update:model-value="onDateModelUpdate"
        @ok="onDateOk"
        @clear="onDateClear"
    >
        <div class="flex min-h-[28px] w-full min-w-0 cursor-pointer items-center rounded px-1.5 transition-colors hover:bg-fill">
            <FieldValueDisplay :field :value="currentValue" compact class="min-w-0 truncate" />
        </div>
    </DooDatePicker>
    <!-- 成员：直接唤起 UserSelectModal -->
    <template v-else-if="field.type === 'user'">
        <div
            class="flex min-h-[28px] w-full min-w-0 cursor-pointer items-center rounded px-1.5 transition-colors hover:bg-fill"
            @click.stop="userModalOpen = true"
        >
            <FieldValueDisplay :field :value="currentValue" compact class="min-w-0 truncate" />
        </div>
        <UserSelectModal
            v-if="userModalOpen"
            v-model:open="userModalOpen"
            :model-value="currentUserIds"
            :multiple-max="field.config?.multiple ? 20 : 1"
            :project-id="userProjectId"
            :title="field.name"
            :before-submit="onUserBeforeSubmit"
        />
    </template>
    <!-- 单选 / 多选 / 文本 / 多行 / 数字 / 链接：气泡内直接编辑 -->
    <DooPopover
        v-else
        v-model:open="popOpen"
        placement="bottom-start"
        :width="popoverWidth"
        class="w-full min-w-0"
        block
    >
        <div
            class="group/cfcell flex min-h-[28px] w-full min-w-0 cursor-pointer items-center justify-between gap-1 rounded px-1.5 transition-colors hover:bg-fill"
            :class="popOpen && 'bg-fill'"
        >
            <FieldValueDisplay :field :value="currentValue" compact class="min-w-0 truncate" />
            <DooIcon
                v-if="field.type === 'url' && currentValue"
                :icon="PencilLine"
                class="shrink-0 text-[12px] text-text-4 opacity-0 transition-opacity group-hover/cfcell:opacity-100"
            />
        </div>
        <template #content>
            <!-- 单选 / 多选选项清单 -->
            <div v-if="field.type === 'select' || field.type === 'multi_select'" class="py-1.5">
                <div class="flex items-center justify-between px-3 py-1 text-[12px] font-medium text-text-3">
                    <span class="truncate">
                        {{ field.name }}
                        <span v-if="field.is_required" class="ml-0.5 text-danger">*</span>
                    </span>
                    <button
                        v-if="!field.is_required && selectedOptionIds.length > 0"
                        type="button"
                        class="inline-flex cursor-pointer items-center gap-0.5 text-[11px] font-normal text-text-3 hover:text-text"
                        @click="clearSelect"
                    >
                        <DooIcon :icon="X" class="text-[12px]" />
                        {{ $L('清除') }}
                    </button>
                </div>
                <div class="max-h-[240px] overflow-y-auto px-1.5">
                    <button
                        v-for="opt in options"
                        :key="opt.id"
                        type="button"
                        :disabled="saving"
                        class="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-fill"
                        @click="pickSelectOption(opt.id)"
                    >
                        <span
                            class="inline-flex max-w-[175px] items-center truncate rounded px-1.5 text-[12px] leading-5 font-medium"
                            :style="opt.color ? tagStyle(opt.color, 0) : undefined"
                        >
                            <span class="truncate" :class="!opt.color && 'text-text'">{{ opt.label }}</span>
                        </span>
                        <DooIcon
                            v-if="selectedOptionIds.includes(opt.id)"
                            :icon="Check"
                            class="shrink-0 text-[14px] text-primary"
                        />
                    </button>
                </div>
            </div>
            <!-- 文本 / 多行 / 数字 / 链接 -->
            <div v-else class="space-y-2.5 p-2.5" @keydown="onKeydown">
                <div class="text-[12px] font-medium text-text-2">
                    <span class="truncate">
                        {{ field.name }}
                        <span v-if="field.is_required" class="ml-0.5 text-danger">*</span>
                    </span>
                </div>
                <DooInputNumber
                    v-if="field.type === 'number'"
                    v-model="numberDraft"
                    size="small"
                    :disabled="saving"
                    :min="field.config?.min ?? undefined"
                    :max="field.config?.max ?? undefined"
                    :precision="field.config?.precision ?? 0"
                    :placeholder="$L('请输入数字')"
                    class="w-full"
                >
                    <template v-if="field.config?.unit && field.config?.unit_position === 'prefix'" #prepend>{{ field.config.unit }}</template>
                    <template v-if="field.config?.unit && field.config?.unit_position !== 'prefix'" #append>{{ field.config.unit }}</template>
                </DooInputNumber>
                <DooInput
                    v-else-if="field.type === 'textarea'"
                    v-model="textDraft"
                    type="textarea"
                    :rows="3"
                    :autosize="{minRows: 3, maxRows: 6}"
                    :disabled="saving"
                    :maxlength="field.config?.max_length ?? 2000"
                    :placeholder="field.config?.placeholder || $L('请输入')"
                />
                <DooInput
                    v-else
                    v-model="textDraft"
                    size="small"
                    :disabled="saving"
                    :maxlength="field.type === 'url' ? 1000 : (field.config?.max_length ?? 200)"
                    :placeholder="field.config?.placeholder || (field.type === 'url' ? 'https://' : $L('请输入'))"
                    clearable
                />
                <div class="flex items-center justify-end gap-1.5 pt-0.5">
                    <DooButton size="small" @click="popOpen = false">{{ $L('取消') }}</DooButton>
                    <DooButton type="primary" size="small" :loading="saving" @click="submitPopoverInput">{{ $L('保存') }}</DooButton>
                </div>
            </div>
        </template>
    </DooPopover>
</template>
