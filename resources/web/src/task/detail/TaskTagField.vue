<script setup lang="ts">
/**
 * 任务详情的标签栏：点标签弹出标签选择（最多 10 个），收起时有变化才保存；没有标签时显示一个圆形加号
 * - 选择里点「添加标签」：收起气泡、打开新建标签（带上搜索词），新建的标签直接加到任务上
 * - open()：从「添加」菜单直接弹出
 */
import {ref, watch} from 'vue'
import {Plus} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {toast} from '@/ui/toast'
import {updateTask} from '../actions'
import TagEditModal from '../tags/TagEditModal.vue'
import {loadProjectTags, type ProjectTag} from '../tags/tags'
import TaskTagSelect from '../tags/TaskTagSelect.vue'
import TaskTags from '../TaskTags.vue'
import type {Task, TaskTag} from '../types'

const {task, readonly = false} = defineProps<{
    task: Task
    readonly?: boolean
}>()

const show = ref(false)
const source = ref<ProjectTag[]>([])
const loading = ref(false)
const value = ref<TaskTag[]>([])
const select = ref<InstanceType<typeof TaskTagSelect>>()
const editModal = ref<InstanceType<typeof TagEditModal>>()

const current = () => task.task_tag ?? []
const tagKey = (tags: readonly TaskTag[]) => JSON.stringify(tags.map(({name, color}) => ({name, color})).sort((a, b) => a.name.localeCompare(b.name)))

watch(show, async open => {
    if (open) {
        value.value = [...current()]
        const first = source.value.length === 0 && value.value.length === 0
        loading.value = first
        try {
            source.value = await loadProjectTags(task.project_id)
        } catch {
            // 拉不到就用已有的
        } finally {
            loading.value = false
        }
    } else if (tagKey(value.value) !== tagKey(current())) {
        void save(value.value)
    }
})

async function save(tags: TaskTag[]) {
    try {
        const result = await updateTask({task_id: task.id, task_tag: tags})
        if (result) {
            toast.success(result.msg)
        }
    } catch (error) {
        alertApiError(error)
    }
}

function onAdd(name: string) {
    // 先还原，收起气泡时不保存
    value.value = [...current()]
    show.value = false
    editModal.value?.open(name ? {name} : {})
}

function onSaved(tags: ProjectTag[]) {
    const added = tags.filter(tag => tag?.id > 0).map(({name, color}) => ({name, color}))
    void save([...added, ...current().filter(tag => !added.some(item => item.name === tag.name))])
    select.value?.clearSearch()
}

defineExpose({open: () => (show.value = true)})
</script>

<template>
    <TaskTags v-if="readonly" :tags="current()" />
    <template v-else>
        <!-- 同旧版按内容宽（标签名 + 说明），太长的说明折行 -->
        <DooPopover v-model:open="show" placement="bottom">
            <div class="flex cursor-pointer flex-wrap gap-2">
                <TaskTags v-if="current().length > 0" :tags="current()" class="[&>li]:cursor-pointer" />
                <span v-else class="flex size-[26px] items-center justify-center rounded-full bg-fill text-text-3 hover:bg-fill-hover">
                    <DooIcon :icon="Plus" />
                </span>
            </div>
            <template #content>
                <div class="max-w-[300px] p-3">
                    <TaskTagSelect ref="select" v-model="value" :source :loading :max="10" @add="onAdd" />
                </div>
            </template>
        </DooPopover>
        <TagEditModal ref="editModal" :project-id="task.project_id" @saved="onSaved" />
    </template>
</template>
