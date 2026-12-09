<script setup lang="ts">
/**
 * 系统设置 · 全局任务自定义字段管理（仅系统管理员）
 * - 挂载在「系统设置 → 任务设置」页签下，操作即时保存（不依赖外层表单提交按钮）
 * - 全局字段对所有项目默认生效，项目内不可修改但可自行弃用
 */
import {onMounted, ref, useTemplateRef} from 'vue'
import {GripVertical, Pencil, Plus, Trash2} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {deleteProjectField, fetchFieldUsage, fetchProjectFields, sortProjectFields} from '@/project/fields/api'
import FieldEditModal from '@/project/fields/FieldEditModal.vue'
import {resolveFieldIcon} from '@/project/fields/icons'
import {useProjectFieldStore} from '@/project/fields/store'
import {fieldTypeLabel, type ProjectField} from '@/project/fields/types'
import {dialog} from '@/ui/dialog'
import {useSortable} from '@/ui/sortable'
import {toast} from '@/ui/toast'
import FormTip from './FormTip.vue'

const fieldStore = useProjectFieldStore()
const editModal = useTemplateRef<InstanceType<typeof FieldEditModal>>('editModal')

const fields = ref<ProjectField[]>([])
const loading = ref(false)
const sortSaving = ref(false)

async function reload() {
    loading.value = true
    try {
        fields.value = await fetchProjectFields(0, true)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

function onSaved() {
    fieldStore.invalidate()
    void reload()
}

async function onDelete(field: ProjectField) {
    try {
        const usage = await fetchFieldUsage(field.id)
        const content = usage.task_count > 0
            ? $L('全局字段「(*)」当前已在 (*) 个项目的 (*) 个任务中填写了数据，删除后全站项目将不再显示该字段。确认删除吗？', field.name, usage.project_count, usage.task_count)
            : $L('确定要删除全局自定义字段「(*)」吗？', field.name)
        void dialog.confirm({
            okType: 'danger',
            title: $L('确认删除'),
            content,
            onOk: async () => {
                const msg = await deleteProjectField(field.id)
                toast.success(msg)
                fieldStore.invalidate()
                void reload()
            },
        })
    } catch (error) {
        alertApiError(error)
    }
}

async function saveSort() {
    sortSaving.value = true
    try {
        toast.success(await sortProjectFields(0, fields.value.map(item => item.id)))
        fieldStore.invalidate()
    } catch (error) {
        alertApiError(error)
    } finally {
        sortSaving.value = false
        void reload()
    }
}

const sortableRef = useSortable({
    handle: '[data-global-drag]',
    disabled: () => sortSaving.value || fields.value.length <= 1,
    onSorted: () => void saveSort(),
})

onMounted(() => {
    void reload()
})
</script>

<template>
    <div class="max-w-[720px]">
        <div v-if="loading && fields.length === 0" class="py-4"><DooSpin /></div>
        <div v-else-if="fields.length === 0" class="text-[13px] text-text-3">
            {{ $L('暂无全局自定义字段') }}
        </div>
        <div v-else class="overflow-x-auto">
            <div class="min-w-[520px] touch:min-w-[610px]">
                <div class="mb-2.5 flex items-center gap-3 text-[13px] text-text-2">
                    <div v-if="fields.length > 1" class="w-6 shrink-0" />
                    <div class="min-w-0 flex-1">{{ $L('名称') }}</div>
                    <div class="w-[100px] shrink-0">{{ $L('类型') }}</div>
                    <div class="w-[160px] shrink-0">{{ $L('规则与展示') }}</div>
                    <div class="w-[68px] shrink-0" />
                </div>
                <div :ref="sortableRef(fields)">
                    <div
                        v-for="field in fields"
                        :key="field.id"
                        class="flex items-center gap-3 border-t border-separator py-2.5 [&.sortable-drag]:border-t-transparent"
                    >
                        <div
                            v-if="fields.length > 1"
                            v-tooltip="$L('拖拽调整排序')"
                            data-global-drag
                            class="inline-flex size-6 shrink-0 cursor-grab items-center justify-center text-[16px] text-text-4 hover:text-primary"
                            :class="sortSaving && 'pointer-events-none opacity-50'"
                        >
                            <DooIcon :icon="GripVertical" />
                        </div>
                        <div class="min-w-0 flex-1">
                            <div class="flex items-center gap-2">
                                <DooIcon :icon="resolveFieldIcon(field)" class="shrink-0 text-[15px] text-text-3" />
                                <span class="truncate text-[14px] text-text">{{ field.name }}</span>
                            </div>
                            <div v-if="field.description" class="mt-0.5 truncate pl-[23px] text-[12px] text-text-3">{{ field.description }}</div>
                        </div>
                        <div class="w-[100px] shrink-0 text-[13px] text-text-2">{{ fieldTypeLabel(field.type) }}</div>
                        <div class="flex w-[160px] shrink-0 flex-wrap items-center gap-1.5">
                            <DooTag v-if="field.is_required" size="small" type="danger">{{ $L('必填') }}</DooTag>
                            <DooTag v-if="field.show_in_card" size="small" type="info">{{ $L('卡片') }}</DooTag>
                            <DooTag v-if="field.show_in_table" size="small">{{ $L('表格') }}</DooTag>
                            <span v-if="!field.is_required && !field.show_in_card && !field.show_in_table" class="text-[13px] text-text-4">—</span>
                        </div>
                        <div class="flex w-[68px] shrink-0 items-center justify-end gap-1">
                            <DooButton
                                v-tooltip="$L('编辑')"
                                class="shrink-0"
                                type="text"
                                :icon="Pencil"
                                :aria-label="$L('编辑')"
                                @click="editModal?.open(field)"
                            />
                            <DooButton
                                v-tooltip="$L('删除')"
                                class="shrink-0"
                                type="text"
                                :icon="Trash2"
                                :aria-label="$L('删除')"
                                @click="onDelete(field)"
                            />
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <DooButton class="mt-4" :icon="Plus" @click="editModal?.open()">{{ $L('新建全局字段') }}</DooButton>
        <FormTip class="mt-2">{{ $L('全局字段默认应用到所有项目；项目内不可修改，可按需启用或弃用。') }}</FormTip>
        <FieldEditModal ref="editModal" :project-id="0" @saved="onSaved" />
    </div>
</template>
