<script setup lang="ts">
/**
 * 任务列表卡：只带任务 ID（0 为还没写完的行），负责人、截止、工作流状态按 ID 取实时数据
 * - 每个 ID 取一次最新数据（正文流式生成时列表逐行变长，300ms 去抖）；取不到且本地没有的显示"无法查看"
 * - 点状态圈或状态标签弹出状态菜单（只列状态，按点击者本人的权限）；改负责人、截止进任务详情
 */
import {computed, onBeforeUnmount, reactive, watch} from 'vue'
import {Circle, CircleCheck, CircleQuestionMark, LoaderCircle} from 'lucide-vue-next'
import type {DootaskLinkType} from '@/app/dootask-link'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {serverNow} from '@/system/server-time'
import {busyTasks} from '@/task/actions'
import {useTaskStore} from '@/task/store'
import TaskFlowTag from '@/task/TaskFlowTag.vue'
import type {Task} from '@/task/types'
import DooIcon from '@/ui/DooIcon.vue'
import UserAvatar from '@/user/UserAvatar.vue'
import {dayjs} from '@/utils/dayjs'
import type {TaskListRow} from '../markdown'

const HYDRATE_DELAY = 300

const {tasks, beforeNavigate} = defineProps<{
    tasks: TaskListRow[]
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const store = useTaskStore()
const missing = reactive(new Set<number>())
const requested = new Set<number>()

const rows = computed(() => tasks.map((row, index) => {
    const task = row.id ? store.find(row.id) ?? null : null
    return {
        ...row,
        key: row.id || `p${index}`,
        task,
        owners: task ? (task.task_user ?? []).filter(user => user.owner === 1).map(user => user.userid).slice(0, 3) : [],
        missing: missing.has(row.id),
    }
}))

let timer: ReturnType<typeof setTimeout> | undefined

function hydrate() {
    for (const {id} of tasks) {
        if (!id || requested.has(id)) {
            continue
        }
        requested.add(id)
        // 卡片里是生成时的任务，显示时总取一次最新数据
        store.loadOne(id, {archived: 'all'}).catch(() => {
            if (!store.find(id)) {
                missing.add(id)
            }
        })
    }
}

watch(() => tasks.map(task => task.id).join(), () => {
    clearTimeout(timer)
    timer = setTimeout(hydrate, HYDRATE_DELAY)
}, {immediate: true})

onBeforeUnmount(() => clearTimeout(timer))

function formatTime(date: string) {
    const time = dayjs(date)
    return time.format(time.isSame(serverNow(), 'year') ? 'MM-DD HH:mm' : 'YYYY-MM-DD')
}

function openMenu(event: MouseEvent, task: Task) {
    runCommand('task.operation', {target: event.currentTarget as Element, task, colors: false, operations: false})
}

function openTask(task: Task) {
    beforeNavigate?.('task')
    runCommand('task.open', task.id)
}
</script>

<template>
    <ul class="text-sm">
        <li
            v-for="(row, index) in rows"
            :key="row.key"
            class="flex min-h-8 items-center gap-2"
        >
            <template v-if="row.task">
                <DooIcon v-if="busyTasks.has(row.task.id)" :icon="LoaderCircle" class="shrink-0 animate-spin text-text-3" />
                <button
                    v-else
                    type="button"
                    class="flex shrink-0 cursor-pointer text-[16px]"
                    :class="row.task.complete_at ? 'text-success' : 'text-text-4 hover:text-primary'"
                    @click="openMenu($event, row.task)"
                >
                    <DooIcon :icon="row.task.complete_at ? CircleCheck : Circle" :solid="!!row.task.complete_at" />
                </button>
                <div class="min-w-0 flex-1 cursor-pointer py-1.5" :class="index > 0 && 'border-t border-separator'" @click="openTask(row.task)">
                    <div class="flex items-center gap-2">
                        <div class="flex min-w-0 flex-1 items-center gap-1.5" :class="row.task.complete_at && 'text-text-3 line-through'">
                            <TaskFlowTag
                                v-if="row.task.flow_item_name"
                                :name="row.task.flow_item_name"
                                :status="row.task.flow_item_status"
                                :color="row.task.flow_item_color"
                                class="cursor-pointer"
                                @click.stop="openMenu($event, row.task)"
                            />
                            <span class="truncate">{{ row.task.name }}</span>
                        </div>
                        <div v-if="row.owners.length" class="flex shrink-0 -space-x-1">
                            <UserAvatar v-for="userid in row.owners" :key="userid" :userid="userid" :size="18" :dot="false" />
                        </div>
                    </div>
                    <div v-if="row.note || row.task.end_at" class="mt-0.5 flex items-center gap-2 text-xs text-text-3">
                        <span class="min-w-0 flex-1 truncate">{{ row.note }}</span>
                        <span
                            v-if="row.task.end_at"
                            class="shrink-0 tabular-nums"
                            :class="!row.task.complete_at && (row.task.overdue ? 'text-danger' : row.task.today ? 'text-warning' : '')"
                        >{{ formatTime(row.task.end_at) }}</span>
                    </div>
                </div>
            </template>
            <template v-else>
                <DooIcon :icon="row.missing ? CircleQuestionMark : LoaderCircle" class="shrink-0 text-[16px] text-text-4" :class="!row.missing && 'animate-spin'" />
                <div class="min-w-0 flex-1 py-1.5" :class="index > 0 && 'border-t border-separator'">
                    <div class="truncate text-text-2">{{ row.name }}</div>
                    <div v-if="row.note" class="mt-0.5 truncate text-xs text-text-3">{{ row.note }}</div>
                </div>
                <span v-if="row.missing" class="shrink-0 text-xs text-text-3">{{ $L('无法查看') }}</span>
            </template>
        </li>
    </ul>
</template>
