<script setup lang="ts">
/**
 * 甘特版面：按列表顺序排出主任务（跟随显示已完成、工作流筛选与搜索），可只看某个列表
 * - 拖动时间条的修改先攒着，右下角显示「未保存计划时间: N」，展开为对照表；保存时逐个提交，取消则还原
 * - 提交时被确认框取消的留在未保存里
 */
import {computed, inject, reactive, ref} from 'vue'
import {ChevronRight, Funnel} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {updateTask} from '@/task/actions'
import {useTaskStore} from '@/task/store'
import type {Task} from '@/task/types'
import type {DropdownEntry} from '@/ui/dropdown'
import type {TableColumn} from '@/ui/table'
import {toast} from '@/ui/toast'
import {dayjs} from '@/utils/dayjs'
import {useColumnStore} from '../columns'
import {PROJECT_PANEL} from '../panel/context'
import {compareColumnTasks, sortColumns} from '../panel/board'
import {ganttRow, taskTimeRange, timeChanged, type TimeRange} from './gantt'
import GanttChart from './GanttChart.vue'

interface EditRow {
    id: number
    label: string
    notime: boolean
    origin: TimeRange
    time: TimeRange
}

const panel = inject(PROJECT_PANEL)!
const columnStore = useColumnStore()
const taskStore = useTaskStore()

const columns = computed(() => sortColumns(columnStore.ofProject(panel.project.value.id)))
/** 只看这个列表，0 为全部 */
const columnId = ref(0)
const edits = reactive(new Map<number, TimeRange>())
const saving = ref(false)
const expanded = ref(false)

const menuWidth = computed(() => windowState.width < 1440 ? 180 : 260)

function columnTasks(id: number): Task[] {
    return panel.tasks.value
        .filter(task => task.column_id === id && task.parent_id === 0 && !panel.taskHidden(task))
        .sort(compareColumnTasks)
}

const columnMenu = computed<DropdownEntry[]>(() => [
    {label: $L('全部'), command: 0, checked: columnId.value === 0},
    ...columns.value.map(column => ({label: `${column.name} (${columnTasks(column.id).length})`, command: column.id, checked: columnId.value === column.id})),
])

const rows = computed(() => columns.value
    .filter(column => columnId.value === 0 || column.id === columnId.value)
    .flatMap(column => columnTasks(column.id))
    .map(task => ganttRow(task, edits.get(task.id))))

const editRows = computed<EditRow[]>(() => [...edits].flatMap(([id, time]) => {
    const task = taskStore.find(id)
    return task ? [{id, label: task.name, notime: !task.start_at || !task.end_at, origin: taskTimeRange(task), time}] : []
}))

const editColumns = computed<TableColumn<EditRow>[]>(() => [
    {key: 'label', title: $L('任务名称'), minWidth: 100, ellipsis: true},
    {key: 'origin', title: $L('原计划时间'), width: 140, align: 'center'},
    {key: 'time', title: $L('新计划时间'), width: 140, align: 'center'},
])

function format(ms: number): string {
    return dayjs(ms).format('YYYY-MM-DD HH:mm')
}

function onChange(id: number, time: TimeRange) {
    const task = taskStore.find(id)
    if (task && timeChanged(taskTimeRange(task), time)) {
        edits.set(id, time)
    } else {
        edits.delete(id)
    }
}

function cancel() {
    edits.clear()
    expanded.value = false
}

async function save() {
    saving.value = true
    let msg = ''
    try {
        for (const {id, time} of editRows.value) {
            try {
                const result = await updateTask({task_id: id, times: [format(time.start), format(time.end)]})
                if (result) {
                    msg = result.msg
                    edits.delete(id)
                }
            } catch (error) {
                edits.delete(id)
                alertApiError(error)
            }
        }
    } finally {
        saving.value = false
    }
    if (msg) {
        toast.success(msg)
    }
    if (edits.size === 0) {
        expanded.value = false
    }
}
</script>

<template>
    <div class="relative min-h-0 flex-1">
        <div class="absolute inset-[15px] overflow-hidden rounded-[3px] bg-surface">
            <GanttChart :rows="rows" :readonly="panel.readonly.value" :menu-width="menuWidth" @change="onChange" @open="id => runCommand('task.open', id)">
                <template #titleTool>
                    <DooDropdown :items="columnMenu" :max-height="400" placement="bottom-end" @command="command => columnId = Number(command)">
                        <span class="flex cursor-pointer px-4 text-[17px] leading-[22px]" :class="columnId > 0 ? 'text-info' : 'text-text-3'">
                            <DooIcon :icon="Funnel" />
                        </span>
                    </DooDropdown>
                </template>
            </GanttChart>

            <!-- 未保存的计划时间 -->
            <div
                class="absolute right-1.5 bottom-1.5 z-4 rounded bg-surface-overlay transition-[translate,opacity] duration-300"
                :class="[edits.size > 0 ? 'translate-x-0 opacity-100' : 'pointer-events-none translate-x-[120%] opacity-0', expanded ? 'w-[500px] max-w-[calc(100%-12px)] p-1.5 shadow-md' : 'border border-separator px-3 py-1.5']"
            >
                <template v-if="expanded">
                    <DooTable :columns="editColumns" :data="editRows" :max-height="600" size="small">
                        <template #cell-origin="{row}">
                            <template v-if="row.notime">-</template>
                            <template v-else>
                                <div>{{ format(row.origin.start) }}</div>
                                <div>{{ format(row.origin.end) }}</div>
                            </template>
                        </template>
                        <template #cell-time="{row}">
                            <div>{{ format(row.time.start) }}</div>
                            <div>{{ format(row.time.end) }}</div>
                        </template>
                    </DooTable>
                    <div class="mt-1.5 flex items-center justify-end gap-2">
                        <DooButton type="text" :loading="saving" @click="cancel">{{ $L('取消') }}</DooButton>
                        <DooButton type="primary" :loading="saving" @click="save">{{ $L('保存') }}</DooButton>
                        <span class="flex cursor-pointer text-[20px] text-text-3 hover:text-text-2" @click="expanded = false"><DooIcon :icon="ChevronRight" /></span>
                    </div>
                </template>
                <div v-else class="flex items-center gap-2">
                    <span class="cursor-pointer text-text-2 underline hover:text-info" @click="expanded = true">{{ $L('未保存计划时间') }}: {{ edits.size }}</span>
                    <DooButton size="small" type="text" :loading="saving" @click="cancel">{{ $L('取消') }}</DooButton>
                    <DooButton size="small" type="primary" :loading="saving" @click="save">{{ $L('保存') }}</DooButton>
                </div>
            </div>
        </div>
    </div>
</template>
