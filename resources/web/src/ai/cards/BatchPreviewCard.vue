<script setup lang="ts">
/**
 * 批量预览卡：逐条勾选、改名后"全部创建"，按当前用户权限逐条调建任务接口，完成后 submit('batch_create') 把结果写回卡片
 * - 已创建：列出建好的任务（点开详情）；已取消；不是发起人：等待发起人确认
 * - 某条失败时那一行显示失败原因，成功的取消勾选
 */
import {computed, ref, watch} from 'vue'
import {CircleAlert, CircleCheck} from 'lucide-vue-next'
import {ApiError} from '@/api/client'
import type {DootaskLinkType} from '@/app/dootask-link'
import {$L} from '@/i18n'
import {formatFieldText, formatNumberValue} from '@/project/fields/format'
import {useProjectFieldStore} from '@/project/fields/store'
import type {ProjectField} from '@/project/fields/types'
import {runCommand} from '@/shell/commands'
import {addTask} from '@/task/actions'
import {useTaskStore} from '@/task/store'
import DooButton from '@/ui/DooButton.vue'
import DooCheckbox from '@/ui/DooCheckbox.vue'
import DooIcon from '@/ui/DooIcon.vue'
import DooInput from '@/ui/DooInput.vue'
import {toast} from '@/ui/toast'
import {dayjs} from '@/utils/dayjs'
import {batchTask} from './batch-task'
import type {BatchPreviewData, CardState} from './types'

const {data, state, canAct, submit, beforeNavigate} = defineProps<{
    data: BatchPreviewData
    state: CardState | null
    canAct: boolean
    submit: (action: string, params?: Record<string, unknown>) => Promise<void>
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

interface Row {
    name: string
    content?: string
    owner?: number[]
    start_at?: string
    end_at?: string
    custom_fields?: Record<string, unknown>
    checked: boolean
    error: string
}

const store = useTaskStore()
const fieldStore = useProjectFieldStore()
const rows = ref<Row[]>([])
const submitting = ref(false)

watch(() => data.items, items => {
    rows.value = (items ?? []).map(item => ({...item, name: item.name ?? '', checked: true, error: ''}))
    const hasCustomFields = rows.value.some(row => row.custom_fields && Object.keys(row.custom_fields).length > 0)
    if (hasCustomFields && data.project_id && data.project_id > 0) {
        void fieldStore.load(data.project_id).catch(() => {})
    }
}, {immediate: true})

const projectFields = computed<ProjectField[]>(() => data.project_id ? fieldStore.fieldsOf(data.project_id) : [])

function matchProjectField(key: string): ProjectField | undefined {
    const trimmed = key.trim()
    if (!trimmed) {
        return undefined
    }
    const lower = trimmed.toLowerCase()
    return projectFields.value.find(field => String(field.id) === trimmed || field.name.trim().toLowerCase() === lower)
}

function formatCustomFieldValue(field: ProjectField | undefined, value: unknown): string {
    if (typeof value === 'boolean') {
        return value ? $L('是') : $L('否')
    }
    if (field) {
        if (field.type === 'number') {
            return formatNumberValue(field, value)
        }
        if (field.type === 'select' || field.type === 'multi_select') {
            const items = Array.isArray(value) ? value : [value]
            const options = field.config?.options ?? []
            return items
                .map(item => {
                    const str = String(item)
                    return options.find(opt => opt.id === str)?.label ?? str
                })
                .filter(Boolean)
                .join('、')
        }
        const formatted = formatFieldText(field, value)
        if (formatted) {
            return formatted
        }
    }
    if (Array.isArray(value)) {
        return value.map(item => String(item)).filter(Boolean).join('、')
    }
    return String(value)
}

function customFieldEntries(cf?: Record<string, unknown>): {label: string, value: string}[] {
    if (!cf || typeof cf !== 'object') {
        return []
    }
    const entries: {label: string, value: string}[] = []
    for (const [rawKey, rawVal] of Object.entries(cf)) {
        if (rawVal === null || rawVal === undefined || rawVal === '' || (Array.isArray(rawVal) && rawVal.length === 0)) {
            continue
        }
        const field = matchProjectField(rawKey)
        const value = formatCustomFieldValue(field, rawVal)
        if (!value) {
            continue
        }
        entries.push({label: field?.name || rawKey, value})
    }
    return entries
}

const status = computed(() => state?.status ?? '')
const editable = computed(() => canAct && !status.value)
const checkedCount = computed(() => rows.value.filter(row => row.checked && row.name.trim()).length)
const created = computed(() => (state?.created ?? []).map(({index, task_id: id}) => ({
    id,
    name: store.find(id)?.name || data.items?.[index]?.name || `#${id}`,
})))

function formatTime(date: string) {
    const time = dayjs(date)
    return time.isValid() ? time.format('MM-DD HH:mm') : date
}

function errorText(error: unknown, fallback: string) {
    return error instanceof ApiError && error.message ? error.message : fallback
}

function openTask(id: number) {
    beforeNavigate?.('task')
    runCommand('task.open', id)
}

async function dismiss() {
    submitting.value = true
    try {
        await submit('dismiss')
    } catch (error) {
        toast.error(errorText(error, $L('操作失败')))
    } finally {
        submitting.value = false
    }
}

async function create() {
    if (submitting.value) {
        return
    }
    submitting.value = true
    const done: {index: number, task_id: number}[] = []
    let failed = 0
    for (const [index, row] of rows.value.entries()) {
        const name = row.name.trim()
        if (!row.checked || !name) {
            continue
        }
        row.error = ''
        try {
            const result = await addTask(batchTask(data, row, name))
            done.push({index, task_id: result.data.id})
            row.checked = false
        } catch (error) {
            failed++
            row.error = errorText(error, $L('创建失败'))
        }
    }
    try {
        if (done.length > 0) {
            await submit('batch_create', {created: done})
        }
        if (failed > 0) {
            toast.warning(done.length > 0 ? $L('部分任务创建失败，失败原因见各条提示') : $L('任务创建失败，失败原因见各条提示'))
        } else {
            toast.success($L('创建成功'))
        }
    } catch (error) {
        toast.error(errorText(error, $L('操作失败')))
    } finally {
        submitting.value = false
    }
}
</script>

<template>
    <div class="text-sm">
        <div class="mb-1.5 truncate text-xs text-text-3">
            {{ $L('项目') }}：{{ data.project_name || `#${data.project_id}` }}<template v-if="data.column"> / {{ data.column }}</template>
        </div>
        <template v-if="status === 'created'">
            <ul>
                <li
                    v-for="item in created"
                    :key="item.id"
                    class="flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-1 hover:bg-fill"
                    @click="openTask(item.id)"
                >
                    <DooIcon :icon="CircleCheck" solid class="shrink-0 text-success" />
                    <span class="truncate">{{ item.name }}</span>
                </li>
            </ul>
            <div class="mt-2 flex justify-end text-xs text-text-3">{{ $L('已创建(*)个任务', created.length) }}</div>
        </template>
        <template v-else>
            <ul>
                <li v-for="(row, index) in rows" :key="index" class="py-0.5" :class="!row.checked && editable && 'opacity-60'">
                    <div class="flex min-h-8 items-center gap-2">
                        <template v-if="editable">
                            <DooCheckbox v-model="row.checked" :disabled="submitting" />
                            <DooInput v-model="row.name" size="small" class="min-w-0 flex-1" :disabled="submitting || !row.checked" :maxlength="255" />
                        </template>
                        <span v-else class="min-w-0 flex-1 truncate">{{ row.name }}</span>
                        <span v-if="row.end_at" class="shrink-0 text-xs text-text-3 tabular-nums">{{ formatTime(row.end_at) }}</span>
                        <DooIcon v-if="row.error" :icon="CircleAlert" solid class="shrink-0 text-danger" :title="row.error" />
                    </div>
                    <div
                        v-if="customFieldEntries(row.custom_fields).length > 0"
                        class="mt-0.5 flex flex-wrap gap-1"
                        :class="editable && 'pl-6'"
                    >
                        <span
                            v-for="entry in customFieldEntries(row.custom_fields)"
                            :key="entry.label"
                            class="inline-flex max-w-full items-center gap-1 rounded bg-fill px-1.5 py-0.5 text-xs text-text-2"
                        >
                            <span class="shrink-0 text-text-3">{{ entry.label }}:</span>
                            <span class="truncate">{{ entry.value }}</span>
                        </span>
                    </div>
                </li>
            </ul>
            <div class="mt-2 flex items-center justify-end gap-2">
                <span v-if="status === 'dismissed'" class="text-xs text-text-3">{{ $L('已取消') }}</span>
                <template v-else-if="canAct">
                    <DooButton size="small" :disabled="submitting" @click="dismiss">{{ $L('取消') }}</DooButton>
                    <DooButton size="small" type="primary" :loading="submitting" :disabled="checkedCount === 0" @click="create">
                        {{ $L('全部创建') }} ({{ checkedCount }})
                    </DooButton>
                </template>
                <span v-else class="text-xs text-text-3">{{ $L('等待发起人确认') }}</span>
            </div>
        </template>
    </div>
</template>
