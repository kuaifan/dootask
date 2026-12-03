<script setup lang="ts">
/**
 * 任务模板抽屉（720 宽）：本项目的全部模板，新建 / 编辑 / 删除 / 设为默认，调整排序
 * - 排序模式下拖左侧把手调整，松手即保存；排序模式时其它操作不可点
 * - 窄屏（抽屉全屏）头部按钮只留图标
 */
import {ref, useTemplateRef, watch} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {Check, Menu, Move, Plus} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import {useSortable} from '@/ui/sortable'
import {toast} from '@/ui/toast'
import type {TaskTemplate} from '../templates'
import {deleteTemplate, loadProjectTemplates, sortTemplates, toggleDefaultTemplate} from './manage'
import TemplateEditModal from './TemplateEditModal.vue'

const {projectId} = defineProps<{
    projectId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const fullscreen = useMediaQuery('(width < 768px)')
const editModal = useTemplateRef<InstanceType<typeof TemplateEditModal>>('editModal')
const templates = ref<TaskTemplate[]>([])
const loading = ref(0)
const sortMode = ref(false)
const sortSaving = ref(false)

async function reload() {
    loading.value++
    try {
        templates.value = await loadProjectTemplates(projectId)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

watch(open, show => {
    if (show) {
        templates.value = []
        sortMode.value = false
        void reload()
    }
})

async function onDefault(template: TaskTemplate) {
    try {
        toast.success(await toggleDefaultTemplate(projectId, template.id))
    } catch (error) {
        alertApiError(error)
    } finally {
        void reload()
    }
}

function onDelete(template: TaskTemplate) {
    void dialog.confirm({
        okType: 'danger',
        title: $L('确认删除'),
        content: $L('确定要删除该模板吗？'),
        onOk: async () => {
            const msg = await deleteTemplate(template.id)
            void reload()
            return msg
        },
    })
}

async function saveSort() {
    sortSaving.value = true
    try {
        toast.success(await sortTemplates(projectId, templates.value.map(template => template.id)))
    } catch (error) {
        alertApiError(error)
    } finally {
        sortSaving.value = false
        void reload()
    }
}

const sortableRef = useSortable({handle: '[data-drag-handle]', disabled: () => !sortMode.value || sortSaving.value, onSorted: () => void saveSort()})
</script>

<template>
    <DooDrawer v-model:open="open" :size="720">
        <div class="absolute inset-0 flex flex-col">
            <div class="flex shrink-0 items-center justify-between pl-5" :class="fullscreen ? 'h-14 pr-14' : 'h-16 pr-16'">
                <div class="flex items-center pr-6 text-[20px] leading-none font-medium text-text">
                    {{ $L('任务模板') }}
                    <DooSpin v-if="loading > 0" class="ml-2" />
                </div>
                <div class="flex items-center" :class="fullscreen ? 'gap-2' : 'gap-3'">
                    <DooButton
                        v-if="templates.length > 0"
                        :type="sortMode ? 'primary' : 'default'"
                        :plain="sortMode"
                        :loading="sortSaving"
                        :icon="Move"
                        @click="sortMode = !sortMode"
                    >
                        <template v-if="!fullscreen">{{ sortMode ? $L('完成排序') : $L('调整排序') }}</template>
                    </DooButton>
                    <DooButton type="primary" plain :icon="Plus" @click="editModal?.open()"><template v-if="!fullscreen">{{ $L('新建模板') }}</template></DooButton>
                </div>
            </div>
            <div class="relative min-h-0 flex-1 overflow-y-auto px-5 pb-5">
                <div v-if="templates.length === 0" class="flex h-full flex-col items-center justify-center p-5 text-center text-text-2">
                    <template v-if="loading === 0">
                        {{ $L('当前项目暂无任务模板') }}
                        <DooButton class="mt-[18px]" type="primary" :icon="Plus" @click="editModal?.open()">{{ $L('新建模板') }}</DooButton>
                    </template>
                </div>
                <div v-else :ref="sortableRef(templates)">
                    <div
                        v-for="template in templates"
                        :key="template.id"
                        class="flex gap-3 border-t border-separator py-4 [&.sortable-drag]:border-t-transparent"
                        :class="sortMode && 'cursor-grab'"
                    >
                        <div v-if="sortMode" data-drag-handle :title="$L('拖拽调整排序')" class="mt-1 inline-flex size-6 shrink-0 cursor-grab items-center justify-center text-[20px] text-text-4 hover:text-primary">
                            <DooIcon :icon="Menu" />
                        </div>
                        <div class="min-w-0 flex-1">
                            <div class="mb-2 flex h-[22px] items-center font-medium text-text">
                                <span class="min-w-0 truncate">{{ template.name }}</span>
                                <span v-if="template.is_default" class="ml-2 shrink-0 rounded-[3px] bg-primary px-2 py-0.5 text-[12px] leading-normal font-normal text-on-accent">{{ $L('默认') }}</span>
                            </div>
                            <div class="text-[13px] break-all text-text-2">
                                <div v-if="template.title" class="mb-1">{{ template.title }}</div>
                                <MarkdownView v-if="template.content" class="leading-normal text-text-3" :text="template.content" plain />
                            </div>
                            <div class="mt-1 flex flex-wrap justify-end gap-x-2">
                                <DooButton class="mt-2" size="small" type="primary" :icon="template.is_default ? Check : undefined" :disabled="sortMode" @click="onDefault(template)">
                                    {{ template.is_default ? $L('取消默认') : $L('设为默认') }}
                                </DooButton>
                                <DooButton class="mt-2" size="small" type="primary" :disabled="sortMode" @click="editModal?.open(template)">{{ $L('编辑') }}</DooButton>
                                <DooButton class="mt-2" size="small" type="danger" :disabled="sortMode" @click="onDelete(template)">{{ $L('删除') }}</DooButton>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <TemplateEditModal ref="editModal" :project-id="projectId" @saved="reload" />
    </DooDrawer>
</template>
