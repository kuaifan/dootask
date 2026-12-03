<script setup lang="ts">
/**
 * 任务标签抽屉（720 宽）：项目的全部标签，新建 / 编辑 / 删除（创建人或项目负责人），项目负责人可调整排序
 * - 排序模式下拖左侧把手调整，松手即保存；排序模式时编辑、删除不可点
 * - 窄屏（抽屉全屏）头部按钮只留图标
 * - 关闭时重拉项目任务（标签名称 / 颜色可能改了）
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useMediaQuery} from '@vueuse/core'
import {Menu, Move, Plus} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import TagEditModal from '@/task/tags/TagEditModal.vue'
import {deleteProjectTag, loadProjectTags, sortProjectTags, type ProjectTag} from '@/task/tags/tags'
import TaskTags from '@/task/TaskTags.vue'
import {useTaskStore} from '@/task/store'
import {dialog} from '@/ui/dialog'
import {useSortable} from '@/ui/sortable'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {useUserStore} from '@/user/store'
import {useProjectStore} from '../store'

const {projectId} = defineProps<{
    projectId: number
}>()

const open = defineModel<boolean>('open', {default: false})

const user = useUserStore()
const projects = useProjectStore()
const fullscreen = useMediaQuery('(width < 768px)')
const editModal = useTemplateRef<InstanceType<typeof TagEditModal>>('editModal')
const tags = ref<ProjectTag[]>([])
const loading = ref(0)
const sortMode = ref(false)
const sortSaving = ref(false)

const isOwner = computed(() => projects.find(projectId)?.owner_userid === user.userId)
const canEdit = (tag: ProjectTag) => tag.userid === user.userId || isOwner.value

async function reload() {
    loading.value++
    try {
        tags.value = await loadProjectTags(projectId)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value--
    }
}

watch(open, show => {
    if (show) {
        tags.value = []
        sortMode.value = false
        void reload()
    }
})

function beforeClose() {
    useTaskStore().load({project_id: projectId}).catch(() => {})
}

function onDelete(tag: ProjectTag) {
    void dialog.confirm({
        okType: 'danger',
        title: $L('确认删除'),
        content: $L('确定要删除该标签吗？'),
        onOk: async () => {
            const msg = await deleteProjectTag(tag.id)
            void reload()
            return msg
        },
    })
}

async function saveSort() {
    sortSaving.value = true
    try {
        toast.success(await sortProjectTags(projectId, tags.value.map(tag => tag.id)))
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
    <DooDrawer v-model:open="open" :size="720" :before-close="beforeClose">
        <div class="absolute inset-0 flex flex-col">
            <div class="flex shrink-0 items-center justify-between pl-5" :class="fullscreen ? 'h-14 pr-14' : 'h-16 pr-16'">
                <div class="flex items-center pr-6 text-[20px] leading-none font-medium text-text">
                    {{ $L('任务标签') }}
                    <DooSpin v-if="loading > 0" class="ml-2" />
                    <template v-else-if="tags.length > 0">({{ tags.length }})</template>
                </div>
                <div class="flex items-center" :class="fullscreen ? 'gap-2' : 'gap-3'">
                    <DooButton
                        v-if="isOwner && tags.length > 0"
                        :type="sortMode ? 'primary' : 'default'"
                        :plain="sortMode"
                        :loading="sortSaving"
                        :icon="Move"
                        @click="sortMode = !sortMode"
                    >
                        <template v-if="!fullscreen">{{ sortMode ? $L('完成排序') : $L('调整排序') }}</template>
                    </DooButton>
                    <DooButton type="primary" plain :icon="Plus" @click="editModal?.open()"><template v-if="!fullscreen">{{ $L('新建标签') }}</template></DooButton>
                </div>
            </div>
            <div class="relative min-h-0 flex-1 overflow-y-auto px-5 pb-5">
                <div v-if="tags.length === 0" class="flex h-full flex-col items-center justify-center p-5 text-center text-text-2">
                    <template v-if="loading === 0">
                        {{ $L('当前项目暂无任务标签') }}
                        <DooButton class="mt-[18px]" type="primary" :icon="Plus" @click="editModal?.open()">{{ $L('新建标签') }}</DooButton>
                    </template>
                </div>
                <div v-else :ref="sortableRef(tags)">
                    <div
                        v-for="tag in tags"
                        :key="tag.id"
                        class="relative flex flex-wrap items-center justify-between gap-4 border-t border-separator py-4 [&.sortable-drag]:border-t-transparent"
                        :class="sortMode && 'cursor-grab'"
                    >
                        <div v-if="sortMode" data-drag-handle :title="$L('拖拽调整排序')" class="inline-flex size-6 shrink-0 cursor-grab items-center justify-center text-[18px] text-text-4 hover:text-primary">
                            <DooIcon :icon="Menu" />
                        </div>
                        <div class="flex max-w-full shrink-0 flex-wrap gap-2">
                            <div class="flex h-[22px] items-center text-text"><TaskTags :tags="[tag]" /></div>
                            <div v-if="tag.desc" class="text-[13px] break-all text-text-2">{{ tag.desc }}</div>
                        </div>
                        <div class="flex flex-1 flex-col items-end gap-2">
                            <div v-if="canEdit(tag)" class="flex items-center gap-2">
                                <DooButton size="small" type="primary" :disabled="sortMode" @click="editModal?.open(tag)">{{ $L('编辑') }}</DooButton>
                                <DooButton size="small" type="danger" :disabled="sortMode" @click="onDelete(tag)">{{ $L('删除') }}</DooButton>
                            </div>
                            <div class="flex items-center gap-1 text-[13px] whitespace-nowrap opacity-50">
                                <span v-if="tag.userid && tag.userid !== user.userId" :title="$L('创建人')" class="inline-flex items-center gap-1">
                                    <UserAvatar :userid="tag.userid" :size="16" :dot="false" />
                                    <UserName :userid="tag.userid" />
                                </span>
                                <span :title="$L('创建时间')">{{ tag.created_at }}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <TagEditModal ref="editModal" :project-id="projectId" @saved="reload" />
    </DooDrawer>
</template>
