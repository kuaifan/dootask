<script setup lang="ts">
/**
 * 项目自定义字段抽屉（720 宽）
 * - 全局字段区：系统管理员统一维护，项目内只读，仅可切换「启用 / 弃用」开关
 * - 项目字段区：项目负责人 / 管理员可新建、编辑、拖拽排序、删除
 * - 关闭抽屉时刷新项目字段缓存与项目任务列表
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {Globe, Menu, Move, Plus} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {useTaskStore} from '@/task/store'
import {dialog} from '@/ui/dialog'
import {useSortable} from '@/ui/sortable'
import {toast} from '@/ui/toast'
import {
    deleteProjectField,
    fetchFieldUsage,
    fetchProjectFields,
    sortProjectFields,
    toggleGlobalField,
} from './api'
import FieldEditModal from './FieldEditModal.vue'
import {resolveFieldIcon} from './icons'
import {useProjectFieldStore} from './store'
import {fieldTypeLabel, type ProjectField} from './types'

const {projectId} = defineProps<{
    projectId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const fieldStore = useProjectFieldStore()
const fullscreen = useMediaQuery('(width < 768px)')
const editModal = useTemplateRef<InstanceType<typeof FieldEditModal>>('editModal')

const loading = ref(0)
const allFields = ref<ProjectField[]>([])
const projectFields = ref<ProjectField[]>([])
const sortMode = ref(false)
const sortSaving = ref(false)
const toggling = ref<Set<number>>(new Set())

const globalFields = computed(() => allFields.value.filter(item => item.scope === 'global'))

async function reload() {
    loading.value++
    try {
        const list = await fetchProjectFields(projectId, true)
        allFields.value = list
        projectFields.value = list.filter(item => item.scope === 'project')
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

watch(open, show => {
    if (show) {
        allFields.value = []
        projectFields.value = []
        sortMode.value = false
        void reload()
    }
})

function beforeClose() {
    fieldStore.load(projectId, true).catch(() => {})
    useTaskStore().load({project_id: projectId}).catch(() => {})
}

async function onToggleGlobal(field: ProjectField, nextValue: boolean) {
    if (toggling.value.has(field.id)) {
        return
    }
    const doToggle = async () => {
        toggling.value.add(field.id)
        try {
            const msg = await toggleGlobalField(projectId, field.id, nextValue)
            field.enabled = nextValue
            toast.success(msg)
            fieldStore.load(projectId, true).catch(() => {})
        } catch (error) {
            alertApiError(error)
        } finally {
            toggling.value.delete(field.id)
        }
    }

    if (!nextValue) {
        void dialog.confirm({
            title: $L('弃用全局字段'),
            content: $L('弃用后，本项目任务将不再显示「(*)」（已填历史数据会保留，重新启用后可恢复）。确认弃用吗？', field.name),
            onOk: doToggle,
        })
    } else {
        await doToggle()
    }
}

async function onDelete(field: ProjectField) {
    try {
        const usage = await fetchFieldUsage(field.id)
        const content = usage.task_count > 0
            ? $L('字段「(*)」当前已在 (*) 个任务中填写了数据，删除后这些任务将不再显示该字段。确认删除吗？', field.name, usage.task_count)
            : $L('确定要删除自定义字段「(*)」吗？', field.name)
        void dialog.confirm({
            okType: 'danger',
            title: $L('确认删除'),
            content,
            onOk: async () => {
                const msg = await deleteProjectField(field.id)
                toast.success(msg)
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
        toast.success(await sortProjectFields(projectId, projectFields.value.map(item => item.id)))
    } catch (error) {
        alertApiError(error)
    } finally {
        sortSaving.value = false
        void reload()
    }
}

const sortableRef = useSortable({
    handle: '[data-drag-handle]',
    disabled: () => !sortMode.value || sortSaving.value,
    onSorted: () => void saveSort(),
})
</script>

<template>
    <DooDrawer v-model:open="open" :size="720" :before-close="beforeClose">
        <div class="absolute inset-0 flex flex-col">
            <div class="flex shrink-0 items-center justify-between pl-5" :class="fullscreen ? 'h-14 pr-14' : 'h-16 pr-16'">
                <div class="flex items-center pr-6 text-[20px] leading-none font-medium text-text">
                    {{ $L('自定义字段') }}
                    <DooSpin v-if="loading > 0" class="ml-2" />
                    <template v-else-if="allFields.length > 0">({{ allFields.length }})</template>
                </div>
                <div class="flex items-center" :class="fullscreen ? 'gap-2' : 'gap-3'">
                    <DooButton
                        v-if="projectFields.length > 1"
                        :type="sortMode ? 'primary' : 'default'"
                        :plain="sortMode"
                        :loading="sortSaving"
                        :icon="Move"
                        @click="sortMode = !sortMode"
                    >
                        <template v-if="!fullscreen">{{ sortMode ? $L('完成排序') : $L('调整排序') }}</template>
                    </DooButton>
                    <DooButton type="primary" plain :icon="Plus" @click="editModal?.open()">
                        <template v-if="!fullscreen">{{ $L('新建字段') }}</template>
                    </DooButton>
                </div>
            </div>

            <div class="relative min-h-0 flex-1 overflow-y-auto px-5 pb-5">
                <div v-if="allFields.length === 0" class="flex h-full flex-col items-center justify-center p-5 text-center text-text-2">
                    <template v-if="loading === 0">
                        {{ $L('当前项目暂无自定义字段') }}
                        <DooButton class="mt-[18px]" type="primary" :icon="Plus" @click="editModal?.open()">{{ $L('新建字段') }}</DooButton>
                    </template>
                </div>
                <template v-else>
                    <!-- 全局字段区 -->
                    <section v-if="globalFields.length > 0" class="mb-6">
                        <div class="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] font-medium text-text-2">
                            <DooIcon :icon="Globe" class="text-[15px] text-primary" />
                            <span>{{ $L('全局字段') }} ({{ globalFields.length }})</span>
                            <span class="font-normal text-text-3">{{ $L('由系统管理员统一配置，本项目不可修改，可选择是否启用') }}</span>
                        </div>
                        <div>
                            <div
                                v-for="field in globalFields"
                                :key="field.id"
                                class="flex items-center justify-between gap-4 border-t border-separator py-4"
                                :class="!field.enabled && 'opacity-55'"
                            >
                                <div class="min-w-0 flex-1">
                                    <div class="flex flex-wrap items-center gap-2">
                                        <DooIcon :icon="resolveFieldIcon(field)" class="shrink-0 text-[15px] text-text-3" />
                                        <span class="font-medium text-text">{{ field.name }}</span>
                                        <DooTag size="small">{{ fieldTypeLabel(field.type) }}</DooTag>
                                        <DooTag v-if="field.is_required" size="small" type="danger">{{ $L('必填') }}</DooTag>
                                        <DooTag v-if="!field.enabled" size="small">{{ $L('已弃用') }}</DooTag>
                                    </div>
                                    <div v-if="field.description" class="mt-1 text-[13px] break-all text-text-2">{{ field.description }}</div>
                                </div>
                                <div class="flex shrink-0 items-center gap-2">
                                    <span class="text-[12px] text-text-3">{{ field.enabled ? $L('已启用') : $L('已弃用') }}</span>
                                    <DooSwitch
                                        :model-value="field.enabled"
                                        :disabled="toggling.has(field.id)"
                                        @update:model-value="val => onToggleGlobal(field, Boolean(val))"
                                    />
                                </div>
                            </div>
                        </div>
                    </section>

                    <!-- 项目专属字段区 -->
                    <section>
                        <div v-if="globalFields.length > 0" class="mb-2 flex items-center justify-between text-[13px] font-medium text-text-2">
                            <span>{{ $L('项目字段') }} ({{ projectFields.length }})</span>
                        </div>
                        <div v-if="projectFields.length === 0" class="flex flex-col items-center justify-center border-t border-separator py-10 text-center text-text-2">
                            {{ $L('当前项目暂无专属自定义字段') }}
                            <DooButton class="mt-[18px]" type="primary" :icon="Plus" @click="editModal?.open()">{{ $L('新建字段') }}</DooButton>
                        </div>
                        <div v-else :ref="sortableRef(projectFields)">
                            <div
                                v-for="field in projectFields"
                                :key="field.id"
                                class="flex items-center justify-between gap-4 border-t border-separator py-4 [&.sortable-drag]:border-t-transparent"
                                :class="sortMode && 'cursor-grab'"
                            >
                                <div class="flex min-w-0 flex-1 items-center gap-3">
                                    <div v-if="sortMode" data-drag-handle :title="$L('拖拽调整排序')" class="inline-flex size-6 shrink-0 cursor-grab items-center justify-center text-[18px] text-text-4 hover:text-primary">
                                        <DooIcon :icon="Menu" />
                                    </div>
                                    <div class="min-w-0 flex-1">
                                        <div class="flex flex-wrap items-center gap-2">
                                            <DooIcon :icon="resolveFieldIcon(field)" class="shrink-0 text-[15px] text-text-3" />
                                            <span class="font-medium text-text">{{ field.name }}</span>
                                            <DooTag size="small">{{ fieldTypeLabel(field.type) }}</DooTag>
                                            <DooTag v-if="field.is_required" size="small" type="danger">{{ $L('必填') }}</DooTag>
                                            <DooTag v-if="field.show_in_card" size="small" type="info">{{ $L('卡片') }}</DooTag>
                                            <DooTag v-if="field.show_in_table" size="small">{{ $L('表格') }}</DooTag>
                                        </div>
                                        <div v-if="field.description" class="mt-1 text-[13px] break-all text-text-2">{{ field.description }}</div>
                                    </div>
                                </div>
                                <div class="flex shrink-0 items-center gap-2">
                                    <DooButton size="small" type="primary" :disabled="sortMode" @click="editModal?.open(field)">{{ $L('编辑') }}</DooButton>
                                    <DooButton size="small" type="danger" :disabled="sortMode" @click="onDelete(field)">{{ $L('删除') }}</DooButton>
                                </div>
                            </div>
                        </div>
                    </section>
                </template>
            </div>
        </div>
        <FieldEditModal ref="editModal" :project-id="projectId" @saved="reload" />
    </DooDrawer>
</template>
