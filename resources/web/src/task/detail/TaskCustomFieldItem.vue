<script setup lang="ts">
/**
 * 任务详情页单个自定义字段的文档流展示与点击原地编辑（方案 A）
 * - 常态完全无灰底、无打叉按钮、无表单边框，与任务详情内置的「优先级 / 截止时间 / 负责人」风格统一
 * - checkbox：单击即切换保存
 * - user：复用 UserSelect，有值时不显示 + 图标（与负责人 / 协助人员一致）
 * - date / datetime：复用 DooDatePicker 默认插槽，常态为纯文本，点击直接弹日历
 * - select / multi_select：常态为彩色胶囊标签，点击弹出选项气泡（1 次点击即保存）
 * - text / textarea / number / url：常态为纯文本或可点击蓝链，点击后原地切为聚焦输入框，失焦/回车保存回纯文本
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {Check, PencilLine, X} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import FieldValueDisplay from '@/project/fields/FieldValueDisplay.vue'
import {satisfiesFieldRequired, taskFieldValue} from '@/project/fields/format'
import {useProjectFieldStore} from '@/project/fields/store'
import type {ProjectField} from '@/project/fields/types'
import {tagStyle} from '@/task/tag-colors'
import type {Task} from '@/task/types'
import {toast} from '@/ui/toast'
import type {SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'

const {task, field, readonly = false} = defineProps<{
    task: Task
    field: ProjectField
    readonly?: boolean
}>()

const fieldStore = useProjectFieldStore()
const editWrap = useTemplateRef<HTMLElement>('editWrap')
const userSelect = useTemplateRef<InstanceType<typeof UserSelect>>('userSelect')

const editing = ref(false)
const popOpen = ref(false)
const dateOpen = ref(false)
const saving = ref(false)

const textDraft = ref('')
const numberDraft = ref<number | null>(null)
const dateDraft = ref('')

const currentValue = computed(() => taskFieldValue(task, field.id))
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

watch(currentValue, val => {
    if (field.type === 'date') {
        dateDraft.value = typeof val === 'string' ? val : ''
    }
}, {immediate: true})

watch(() => task.id, () => {
    editing.value = false
    popOpen.value = false
    dateOpen.value = false
})

function sameValue(a: unknown, b: unknown): boolean {
    return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

async function commitValue(next: unknown): Promise<boolean> {
    if (readonly || saving.value) {
        return false
    }
    if (sameValue(next, currentValue.value)) {
        return true
    }
    if (!satisfiesFieldRequired(field, next)) {
        toast.warning($L('字段「(*)」为必填项', field.name))
        return false
    }
    saving.value = true
    try {
        const res = await fieldStore.updateTaskFields(task.id, {[field.id]: next ?? null})
        toast.success(res.msg)
        return true
    } catch (error) {
        alertApiError(error)
        return false
    } finally {
        saving.value = false
    }
}

function startEdit() {
    if (readonly || saving.value) {
        return
    }
    const val = currentValue.value
    if (field.type === 'number') {
        numberDraft.value = val === null || val === undefined || val === '' ? null : Number(val)
    } else {
        textDraft.value = val === null || val === undefined ? '' : String(val)
    }
    editing.value = true
    void nextTick(() => {
        const el = editWrap.value?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
        el?.focus()
    })
}

function cancelEdit() {
    editing.value = false
}

async function finishEdit() {
    if (!editing.value) {
        return
    }
    if (field.type === 'number') {
        // 等待 NumberField 失焦回调先把输入文本同步到 numberDraft
        await nextTick()
        if (!editing.value) {
            return
        }
        editing.value = false
        const val = numberDraft.value === null || Number.isNaN(numberDraft.value) ? null : numberDraft.value
        await commitValue(val)
        return
    }
    editing.value = false
    const next = field.type === 'textarea' ? textDraft.value : textDraft.value.trim()
    await commitValue(next === '' ? null : next)
}

function onEditFocusOut(event: FocusEvent) {
    const nextTarget = event.relatedTarget as Node | null
    if (nextTarget && editWrap.value?.contains(nextTarget)) {
        return
    }
    void finishEdit()
}

function onEditKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
        event.stopPropagation()
        cancelEdit()
    } else if (event.key === 'Enter' && field.type !== 'textarea') {
        event.preventDefault()
        if (field.type === 'number') {
            ;(event.target as HTMLElement | null)?.blur()
            return
        }
        void finishEdit()
    }
}

function pickSelectOption(optId: string) {
    if (field.type === 'select') {
        const next = selectedOptionIds.value[0] === optId && !field.is_required ? null : optId
        popOpen.value = false
        void commitValue(next)
        return
    }
    const set = new Set(selectedOptionIds.value)
    if (set.has(optId)) {
        set.delete(optId)
    } else {
        set.add(optId)
    }
    void commitValue(Array.from(set))
}

function clearSelect() {
    popOpen.value = false
    void commitValue(field.type === 'multi_select' ? [] : null)
}

function onDateUpdate(val: unknown) {
    const str = typeof val === 'string' ? val : ''
    dateDraft.value = str
    if (!field.config?.include_time) {
        void commitValue(str || null)
    }
}

function onDateOk() {
    void commitValue(dateDraft.value || null)
}

function onDateClear() {
    dateDraft.value = ''
    void commitValue(null)
}

async function onUserSubmit(keys: SelectKey[]) {
    const ids = keys.map(Number).filter(id => id > 0)
    const next = field.config?.multiple ? ids : ids.slice(0, 1)
    if (!satisfiesFieldRequired(field, next)) {
        toast.warning($L('字段「(*)」为必填项', field.name))
        return false
    }
    if (sameValue(next, currentValue.value)) {
        return
    }
    const ok = await commitValue(next)
    if (!ok) {
        return false
    }
}

/** 供「+ 添加」菜单选中该字段后直接触发对应编辑态 */
function open() {
    if (readonly || saving.value) {
        return
    }
    switch (field.type) {
        case 'text':
        case 'textarea':
        case 'number':
        case 'url':
            startEdit()
            break
        case 'select':
        case 'multi_select':
            popOpen.value = true
            break
        case 'date':
            dateOpen.value = true
            break
        case 'user':
            userSelect.value?.open()
            break
        case 'checkbox':
            break
    }
}

defineExpose({open})
</script>

<template>
    <!-- 只读态 -->
    <div v-if="readonly" class="flex min-h-8 items-center py-1 leading-6">
        <FieldValueDisplay :field :value="currentValue" :placeholder="$L('未设置')" />
    </div>

    <!-- 复选框：本身无灰底，直接切换 -->
    <div v-else-if="field.type === 'checkbox'" class="flex min-h-8 items-center">
        <DooCheckbox
            :model-value="currentValue === true"
            :disabled="saving"
            @update:model-value="val => void commitValue(Boolean(val))"
        >
            {{ field.description || $L('是') }}
        </DooCheckbox>
    </div>

    <!-- 成员：与任务详情「负责人 / 协助人员」完全一致 -->
    <div v-else-if="field.type === 'user'" class="flex min-h-8 items-center">
        <UserSelect
            ref="userSelect"
            class="py-0!"
            :model-value="currentUserIds"
            :multiple-max="field.config?.multiple ? 20 : 1"
            :project-id="userProjectId"
            :add-icon="currentUserIds.length === 0"
            :disabled="saving"
            :title="field.name"
            :before-submit="onUserSubmit"
        />
    </div>

    <!-- 日期 / 日期时间：与任务详情「截止时间」一致，默认插槽纯文本触发 -->
    <DooDatePicker
        v-else-if="field.type === 'date'"
        v-model:open="dateOpen"
        :model-value="dateDraft"
        :type="field.config?.include_time ? 'datetime' : 'date'"
        :format="dateFormat"
        :value-format="dateFormat"
        :clearable="!field.is_required"
        :disabled="saving"
        :confirm="!!field.config?.include_time"
        placement="bottom-start"
        @update:model-value="onDateUpdate"
        @ok="onDateOk"
        @clear="onDateClear"
    >
        <div
            class="-ml-1.5 flex min-h-8 w-fit cursor-pointer items-center rounded px-1.5 py-1 leading-6 transition-colors hover:bg-fill/70"
            :class="saving && 'pointer-events-none opacity-60'"
        >
            <FieldValueDisplay :field :value="currentValue" :placeholder="$L('未设置')" />
        </div>
    </DooDatePicker>

    <!-- 单选 / 多选：常态彩色胶囊无灰底，点击弹选项气泡 -->
    <DooPopover
        v-else-if="field.type === 'select' || field.type === 'multi_select'"
        v-model:open="popOpen"
        placement="bottom-start"
        :width="240"
        block
        class="w-full min-w-0"
    >
        <div
            class="-ml-1.5 flex min-h-8 w-fit cursor-pointer items-center rounded px-1.5 py-1.5 leading-5 transition-colors hover:bg-fill/70"
            :class="[popOpen && 'bg-fill/70', saving && 'pointer-events-none opacity-60']"
        >
            <FieldValueDisplay :field :value="currentValue" :placeholder="$L('未设置')" />
        </div>
        <template #content>
            <div class="py-1.5">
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
        </template>
    </DooPopover>

    <!-- 文本 / 多行 / 数字 / 链接：编辑态 -->
    <div
        v-else-if="editing"
        ref="editWrap"
        class="w-full py-0.5"
        :class="field.type === 'number' ? 'max-w-[240px]' : field.type === 'textarea' ? 'max-w-[420px]' : 'max-w-[360px]'"
        @focusout="onEditFocusOut"
        @keydown="onEditKeydown"
    >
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
            size="small"
            :rows="2"
            :autosize="{minRows: 2, maxRows: 6}"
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
            :clearable="!field.is_required"
            class="[&_i]:opacity-0 hover:[&_i]:opacity-100 focus-within:[&_i]:opacity-100"
        />
    </div>

    <!-- 文本 / 多行 / 数字 / 链接：常态纯净文档流展示 -->
    <div
        v-else
        class="group/cfitem -ml-1.5 flex min-h-8 w-fit max-w-full cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 leading-6 transition-colors hover:bg-fill/70"
        :class="saving && 'pointer-events-none opacity-60'"
        @click="startEdit"
    >
        <FieldValueDisplay :field :value="currentValue" :placeholder="$L('未设置')" class="min-w-0" />
        <button
            v-if="field.type === 'url' && currentValue"
            v-tooltip="$L('编辑')"
            type="button"
            class="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-text-4 opacity-0 transition-opacity hover:text-text group-hover/cfitem:opacity-100"
            @click.stop="startEdit"
        >
            <DooIcon :icon="PencilLine" class="text-[13px]" />
        </button>
    </div>
</template>
