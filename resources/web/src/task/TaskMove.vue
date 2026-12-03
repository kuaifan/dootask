<script setup lang="ts">
/**
 * 移动 / 复制任务：选目标项目和列表，左边是移动前（只读），右边是移动后的状态、负责人、协助人
 * - 移动后的状态用任务操作菜单的只选状态模式，按目标项目的工作流选；目标项目没有工作流时为「转为已完成 / 转为未完成」
 * - 换项目时状态清空（同项目恢复原状态），负责人、协助人只保留目标项目的成员
 * - 移动到原位置提示「未变更移动项」；接口要求选状态（ret 102）时提示「请选择移动后状态」
 *
 * <TaskMove v-model:open="show" :task="task" type="copy" />
 */
import {computed, ref, watch} from 'vue'
import {ApiError, get} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {useProjectStore, type Project} from '@/project/store'
import {toast} from '@/ui/toast'
import type {SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import {moveTask, MOVE_NEED_FLOW} from './actions'
import ProjectColumnSelect from './ProjectColumnSelect.vue'
import TaskFlowTag from './TaskFlowTag.vue'
import TaskMenu from './TaskMenu.vue'
import type {Task, TaskChange} from './types'

const MAX_USERS = 10

const {task, type = 'move'} = defineProps<{
    task: Task
    type?: 'move' | 'copy'
}>()

const open = defineModel<boolean>('open', {default: false})

interface FlowChoice {
    flow_item_id: number
    flow_item_name: string
    flow_item_status: string
    flow_item_color?: string | null
    /** 没有工作流时：转为已完成 / 未完成 */
    completed?: boolean
}

const projectStore = useProjectStore()

const target = ref<number[]>([])
const flow = ref<FlowChoice | null>(null)
const owners = ref<SelectKey[]>([])
const assists = ref<SelectKey[]>([])
const loading = ref(false)

const copy = computed(() => type === 'copy')
const usersOf = (owner: boolean) => (task.task_user ?? []).filter(user => !!user.owner === owner).map(user => user.userid)
const oldOwners = computed(() => usersOf(true))
const oldAssists = computed(() => usersOf(false))
// 菜单里的草稿任务：状态为已选的（未选为 0），完成与否跟着已选的走
const draft = computed<Task>(() => ({
    ...task,
    project_id: target.value[0] ?? task.project_id,
    flow_item_id: flow.value?.flow_item_id ?? 0,
    complete_at: flow.value?.completed === undefined ? task.complete_at : flow.value.completed ? task.complete_at || '1' : null,
}))

watch(open, show => {
    if (show) {
        target.value = [task.project_id, task.column_id]
        void resetTarget()
    }
}, {immediate: true})

watch(() => target.value[0], (projectId, old) => {
    if (open.value && old !== undefined && projectId !== old) {
        void resetTarget()
    }
})

/** 按目标项目重置状态和人员；项目列表缓存不含成员时按需补拉一次 */
async function resetTarget() {
    const projectId = target.value[0] ?? 0
    flow.value = projectId === task.project_id && task.flow_item_id
        ? {flow_item_id: task.flow_item_id, flow_item_name: task.flow_item_name ?? '', flow_item_status: task.flow_item_status ?? '', flow_item_color: task.flow_item_color}
        : null
    if (!projectId) {
        owners.value = []
        assists.value = []
        return
    }
    let project = projectStore.find(projectId)
    if (!project?.project_user?.length) {
        try {
            const {data} = await get<Project>('project/one', {project_id: projectId})
            projectStore.save(data)
            project = projectStore.find(projectId) ?? data
        } catch {
            // 拉取失败按现有缓存处理
        }
        if (!open.value || target.value[0] !== projectId) {
            return
        }
    }
    const members = new Set((project?.project_user ?? []).map(user => user.userid))
    owners.value = oldOwners.value.filter(id => members.has(id))
    assists.value = oldAssists.value.filter(id => members.has(id))
}

function onStatus(change: TaskChange) {
    if (change.flow_item_id) {
        flow.value = {
            flow_item_id: change.flow_item_id,
            flow_item_name: change.flow_item_name ?? '',
            flow_item_status: change.flow_item_status ?? '',
            flow_item_color: change.flow_item_color,
        }
        return
    }
    const completed = !!change.complete_at
    flow.value = {flow_item_id: 0, flow_item_name: completed ? $L('转为已完成') : $L('转为未完成'), flow_item_status: completed ? 'end' : 'start', completed}
}

async function submit() {
    const [projectId, columnId] = target.value
    if (!copy.value && projectId === task.project_id && columnId === task.column_id) {
        toast.error($L('未变更移动项'))
        return
    }
    loading.value = true
    try {
        const msg = await moveTask({
            task_id: task.id,
            project_id: projectId ?? 0,
            column_id: columnId ?? 0,
            flow_item_id: flow.value?.flow_item_id ?? 0,
            owner: owners.value.filter(id => typeof id === 'number'),
            assist: assists.value.filter(id => typeof id === 'number'),
            completed: flow.value?.completed,
        }, copy.value)
        toast.success(msg)
        open.value = false
    } catch (error) {
        if (error instanceof ApiError && error.ret === MOVE_NEED_FLOW) {
            toast.error($L('请选择移动后状态'))
        } else {
            alertApiError(error)
        }
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <DooModal v-model:open="open" :width="540" :title="copy ? $L('复制任务') : $L('移动任务')">
        <ProjectColumnSelect v-model="target" />
        <div class="mt-4 flex gap-2.5 narrow:flex-col">
            <section class="min-w-0 flex-1 p-[5px]">
                <div class="mb-2.5 font-bold">{{ copy ? $L('复制前') : $L('移动前') }}</div>
                <div class="flex items-center py-[5px] leading-9">
                    <span class="w-[60px] shrink-0 text-text-2">{{ $L('状态') }}:</span>
                    <div class="flex opacity-50">
                        <TaskFlowTag v-if="task.flow_item_name" :name="task.flow_item_name" :status="task.flow_item_status" :color="task.flow_item_color" />
                        <TaskFlowTag v-else-if="task.complete_at" :name="$L('已完成')" status="end" />
                        <TaskFlowTag v-else :name="$L('未完成')" status="start" />
                    </div>
                </div>
                <div class="flex py-[5px] leading-9 narrow:block">
                    <span class="w-[60px] shrink-0 text-text-2">{{ $L('负责人') }}:</span>
                    <UserSelect :model-value="oldOwners" class="min-w-0 opacity-50" :avatar-size="28" :project-id="task.project_id" :add-icon="false" disabled />
                </div>
                <div class="flex py-[5px] leading-9 narrow:block">
                    <span class="w-[60px] shrink-0 text-text-2">{{ $L('协助人') }}:</span>
                    <UserSelect :model-value="oldAssists" class="min-w-0 opacity-50" :avatar-size="28" :project-id="task.project_id" :add-icon="false" disabled />
                </div>
            </section>
            <section class="min-w-0 flex-1 p-[5px]">
                <div class="mb-2.5 font-bold">{{ copy ? $L('复制后') : $L('移动后') }}</div>
                <div class="flex items-center gap-1.5 py-[5px] leading-9">
                    <span class="w-[60px] shrink-0 text-text-2">{{ $L('状态') }}:</span>
                    <TaskMenu :task="draft" :project-id="target[0]" :colors="false" :actions="false" placement="bottom-start" @update="onStatus">
                        <TaskFlowTag v-if="flow?.flow_item_name" :name="flow.flow_item_name" :status="flow.flow_item_status" :color="flow.flow_item_color" />
                    </TaskMenu>
                </div>
                <div class="flex py-[5px] leading-9 narrow:block">
                    <span class="w-[60px] shrink-0 text-text-2">{{ $L('负责人') }}:</span>
                    <UserSelect
                        v-model="owners"
                        class="min-w-0"
                        :multiple-max="MAX_USERS"
                        :avatar-size="28"
                        :project-id="target[0]"
                        :disabled-choice="assists"
                        :add-icon="false"
                    />
                </div>
                <div class="flex py-[5px] leading-9 narrow:block">
                    <span class="w-[60px] shrink-0 text-text-2">{{ $L('协助人') }}:</span>
                    <UserSelect
                        v-model="assists"
                        class="min-w-0"
                        :multiple-max="MAX_USERS"
                        :avatar-size="28"
                        :project-id="target[0]"
                        :disabled-choice="owners"
                        :add-icon="false"
                    />
                </div>
            </section>
        </div>
        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ copy ? $L('复制') : $L('确定') }}</DooButton>
        </template>
    </DooModal>
</template>
