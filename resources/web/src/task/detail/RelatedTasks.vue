<script setup lang="ts">
/**
 * 主任务的关联任务（在消息 / 描述里互相提到的任务）：方向图标（我提到它 →、它提到我 ←、互相 ⇄）、编号、名称、
 * 不同项目时的项目名、列表名、状态；点一行打开该任务，悬停露出 × 解除关联（只读时没有）
 * - 推送说关联有变化（relationVersion）时重新拉；列表变化时 emit count（使用方据此决定是否显示这一栏）
 */
import {computed, ref, watch} from 'vue'
import {ArrowLeft, ArrowLeftRight, ArrowRight, X} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import {useTaskDetailStore} from '../detail'
import {fetchRelatedTasks, removeRelatedTask, type RelatedTask} from '../related'
import TaskFlowTag from '../TaskFlowTag.vue'
import type {Task} from '../types'

const {task, readonly = false} = defineProps<{
    task: Task
    readonly?: boolean
}>()

const emit = defineEmits<{
    count: [count: number]
}>()

const detailStore = useTaskDetailStore()
const list = ref<RelatedTask[]>([])
let requestKey = 0

watch(() => list.value.length, count => emit('count', count))
watch(
    () => [task.id, detailStore.relationVersion.get(task.id) ?? 0],
    ([id], old) => {
        if (old && old[0] !== id) {
            list.value = []
        }
        void load()
    },
    {immediate: true},
)

async function load() {
    const id = task.id
    const key = ++requestKey
    try {
        const related = await fetchRelatedTasks(id)
        if (key === requestKey) {
            list.value = related
        }
    } catch {
        if (key === requestKey) {
            list.value = []
        }
    }
}

const direction = (item: RelatedTask) => {
    if (item.mention && item.mentioned_by) {
        return {icon: ArrowLeftRight, class: 'text-success-text'}
    }
    return item.mentioned_by ? {icon: ArrowLeft, class: 'text-warning-text'} : {icon: ArrowRight, class: 'text-primary'}
}

const items = computed(() => list.value.map(item => ({...item, direction: direction(item)})))

function open(item: RelatedTask) {
    if (item.related_task_id !== task.id) {
        runCommand('task.open', item.related_task_id)
    }
}

function remove(item: RelatedTask) {
    void dialog.confirm({
        okType: 'danger',
        content: $L('确定要解除与任务 #(*) 的关联吗？', item.related_task_id),
        onOk: async () => {
            await removeRelatedTask(task.id, item.related_task_id)
            void load()
        },
    })
}
</script>

<template>
    <ul class="flex flex-col gap-1">
        <li
            v-for="item in items"
            :key="item.related_task_id"
            class="group/rel flex h-7 cursor-pointer items-center gap-2 rounded-md px-1 hover:bg-fill-hover"
            @click="open(item)"
        >
            <span class="flex size-5 shrink-0 items-center justify-center rounded-full bg-fill text-[12px]" :class="item.direction.class">
                <DooIcon :icon="item.direction.icon" />
            </span>
            <span class="flex min-w-0 flex-1 items-center gap-1">
                <span class="shrink-0 text-text-4">#{{ item.related_task_id }}</span>
                <span class="truncate font-medium text-text-2">{{ item.task.name }}</span>
            </span>
            <span v-if="item.task.project_name && item.task.project_id !== task.project_id" class="max-w-40 shrink-0 truncate text-[12px] text-text-3">{{ item.task.project_name }}</span>
            <span v-if="item.task.column_name" class="max-w-40 shrink-0 truncate text-[12px] text-text-3">{{ item.task.column_name }}</span>
            <TaskFlowTag v-if="item.task.flow_item_name" :name="item.task.flow_item_name" :status="item.task.flow_item_status" :color="item.task.flow_item_color" />
            <TaskFlowTag v-else-if="item.task.complete_at" :name="$L('已完成')" status="end" />
            <span v-else-if="item.task.archived_at" class="shrink-0 rounded-[3px] px-0.5 text-[12px] leading-[18px] text-(--color-status-archived)">{{ $L('已归档') }}</span>
            <span v-if="!readonly" class="flex shrink-0 items-center text-text-4 opacity-0 transition-opacity group-hover/rel:opacity-100 pointer-coarse:opacity-100 hover:text-text-2" @click.stop="remove(item)">
                <DooIcon :icon="X" />
            </span>
        </li>
    </ul>
</template>
