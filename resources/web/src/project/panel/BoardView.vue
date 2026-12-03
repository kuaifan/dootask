<script setup lang="ts">
/**
 * 看板版面：横向排开项目的列表，列表和任务都能拖动排序，末尾添加列表
 * - 拖动后先按新顺序更新本地再提交 project/sort，失败提示并重新拉取
 * - 列表菜单：修改名称、归档列表里已完成的任务、删除列表、改颜色
 * - 触屏、App、负责人视角不能拖动
 */
import {computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref, useTemplateRef, watch} from 'vue'
import Sortable from 'sortablejs'
import {Plus} from 'lucide-vue-next'
import {post} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {isApp} from '@/platform/env'
import {archiveTask, saveTaskBrowse} from '@/task/actions'
import {mergeSubTasks, type DisplayTask} from '@/task/rules'
import {useTaskStore} from '@/task/store'
import type DooInput from '@/ui/DooInput.vue'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {useColumnStore, type ProjectColumn} from '../columns'
import BoardColumn from './BoardColumn.vue'
import {columnSortPatches, compareColumnTasks, sameOrder, sortColumns, taskSortPatches, type ColumnCommand, type ColumnOrder} from './board'
import {PROJECT_PANEL} from './context'
import {useLazyRender} from './lazy-render'

const panel = inject(PROJECT_PANEL)!
const columnStore = useColumnStore()
const taskStore = useTaskStore()
const touch = useTouch()

const board = useTemplateRef<HTMLElement>('board')
const list = useTemplateRef<HTMLElement>('list')
const addInput = useTemplateRef<InstanceType<typeof DooInput>>('addInput')

const projectId = computed(() => panel.project.value.id)
const readonly = computed(() => panel.readonly.value)
const columns = computed(() => sortColumns(columnStore.ofProject(projectId.value)))

const columnTasks = computed(() => {
    const map = new Map<number, DisplayTask[]>()
    for (const column of columns.value) {
        const tasks = panel.tasks.value.filter(task => task.column_id === column.id)
        map.set(column.id, mergeSubTasks(tasks, taskStore.find).sort(compareColumnTasks))
    }
    return map
})

const currentOrder = computed<ColumnOrder[]>(() => columns.value.map(({id}) => ({id, task: columnTasks.value.get(id)?.map(task => task.id) ?? []})))

/** 提交排序期间不能再拖 */
const sorting = ref(false)
const dragDisabled = computed(() => sorting.value || readonly.value || isApp || touch.value)
/** 正在改的列表 */
const columnLoading = reactive(new Set<number>())
/** 打开了顶部添加任务的列表 */
const topShow = reactive(new Set<number>())

// 列表在看板可视区内才渲染卡片
const columnLazy = useLazyRender(() => board.value)
const vLazy = columnLazy.vLazy

/** 按界面上的顺序读出列表和任务 */
function readOrder(): ColumnOrder[] {
    return [...list.value!.querySelectorAll<HTMLElement>(':scope > li[data-column-id]')].map(el => ({
        id: Number(el.dataset['columnId']),
        task: [...el.querySelectorAll<HTMLElement>('li[data-task-id]')].map(item => Number(item.dataset['taskId'])),
    }))
}

async function saveSort(order: ColumnOrder[], onlyColumn: boolean) {
    if (sameOrder(order, currentOrder.value)) {
        return
    }
    if (onlyColumn) {
        columnStore.save(columnSortPatches(order).map(patch => ({...columns.value.find(({id}) => id === patch.id)!, ...patch})))
    } else {
        taskStore.save(taskSortPatches(order, panel.tasks.value))
    }
    sorting.value = true
    try {
        const {msg} = await post('project/sort', {project_id: projectId.value, sort: order, only_column: onlyColumn ? 1 : 0})
        toast.success(msg)
    } catch (error) {
        alertApiError(error)
        const reload = onlyColumn ? columnStore.load(projectId.value) : taskStore.loadForProject(projectId.value)
        reload.catch(reason => console.warn('[board]', reason))
    } finally {
        sorting.value = false
    }
}

function onTaskDrop(revert: () => void) {
    const order = readOrder()
    revert()
    void saveSort(order, false)
}

let sortable: Sortable | undefined
let dragNext: Node | null = null

onMounted(() => {
    sortable = Sortable.create(list.value!, {
        animation: 150,
        draggable: 'li[data-column-id]',
        handle: '[data-column-handle]',
        disabled: dragDisabled.value,
        onStart: ({item}) => {
            dragNext = item.nextSibling
        },
        onEnd: ({item, from, oldIndex, newIndex}) => {
            const order = readOrder()
            from.insertBefore(item, dragNext)
            dragNext = null
            if (oldIndex !== newIndex) {
                void saveSort(order, true)
            }
        },
    })
})

watch(dragDisabled, value => sortable?.option('disabled', value))

onBeforeUnmount(() => sortable?.destroy())

function setTopShow(id: number, show: boolean) {
    if (show) {
        topShow.add(id)
    } else {
        topShow.delete(id)
    }
}

async function updateColumn(column: ProjectColumn, data: Pick<ProjectColumn, 'name'> | Pick<ProjectColumn, 'color'>): Promise<void> {
    if (columnLoading.has(column.id)) {
        return
    }
    columnLoading.add(column.id)
    try {
        const res = await post<ProjectColumn>('project/column/update', {...data, column_id: column.id})
        columnStore.save(res.data)
    } catch (error) {
        columnStore.load(projectId.value).catch(reason => console.warn('[board]', reason))
        throw error
    } finally {
        columnLoading.delete(column.id)
    }
}

function renameColumn(column: ProjectColumn) {
    void dialog.input({
        title: $L('修改列表'),
        placeholder: $L('输入列表名称'),
        value: column.name,
        autofocus: true,
        onOk: value => {
            const name = value.trim()
            if (!name) {
                return $L('列表名称不能为空')
            }
            return updateColumn(column, {name})
        },
    })
}

function archiveCompleted(column: ProjectColumn) {
    const tasks = (columnTasks.value.get(column.id) ?? []).filter(task => task.complete_at)
    if (tasks.length === 0) {
        toast.warning($L('当前列表没有可归档的已完成任务'))
        return
    }
    void dialog.confirm({
        okType: 'warning',
        title: $L('归档已完成任务'),
        content: $L('你确定将列表【(*)】中所有已完成的任务归档吗？', column.name),
        onOk: async () => {
            try {
                for (const task of tasks) {
                    await archiveTask(task.id)
                    saveTaskBrowse(task.id)
                }
            } catch (error) {
                throw error instanceof Error && error.message ? error : new Error($L('归档失败，请稍后再试'))
            }
            return $L('已归档列表中所有已完成任务')
        },
    })
}

function removeColumn(column: ProjectColumn) {
    void dialog.confirm({
        okType: 'danger',
        title: $L('删除列表'),
        content: $L('你确定要删除列表【(*)】及列表内的任务吗？', column.name),
        onOk: async () => {
            if (columnLoading.has(column.id)) {
                return
            }
            columnLoading.add(column.id)
            try {
                return await columnStore.remove(column.id)
            } finally {
                columnLoading.delete(column.id)
            }
        },
    })
}

function onColumnCommand(column: ProjectColumn, command: ColumnCommand) {
    if (readonly.value) {
        return
    }
    if (command === 'title') {
        renameColumn(column)
    } else if (command === 'archive') {
        archiveCompleted(column)
    } else if (command === 'remove') {
        removeColumn(column)
    } else {
        updateColumn(column, {color: command.slice('color:'.length)}).catch(alertApiError)
    }
}

// 添加列表
const addShow = ref(false)
const addName = ref('')
const adding = ref(false)

async function openAdd() {
    addShow.value = true
    await nextTick()
    addInput.value?.focus()
}

function onAddBlur() {
    if (addName.value === '') {
        addShow.value = false
    }
}

async function submitAdd() {
    const name = addName.value.trim()
    if (!name || adding.value) {
        return
    }
    adding.value = true
    try {
        const {data, msg} = await post<ProjectColumn>('project/column/add', {project_id: projectId.value, name}, {spinner: 600})
        toast.success(msg)
        addName.value = ''
        columnStore.save(data)
    } catch (error) {
        alertApiError(error)
    } finally {
        adding.value = false
    }
}
</script>

<template>
    <div ref="board" class="flex min-h-0 flex-1 overflow-x-auto overflow-y-hidden pt-[15px]" :class="windowState.portrait && '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden'">
        <ul ref="list" class="inline-flex items-start justify-between">
            <BoardColumn
                v-for="column in columns"
                :key="column.id"
                v-lazy="`column-${column.id}`"
                :column="column"
                :tasks="columnTasks.get(column.id) ?? []"
                :readonly="readonly"
                :drag-disabled="dragDisabled"
                :loading="columnLoading.has(column.id)"
                :top-show="topShow.has(column.id)"
                :visible="columnLazy.visible(`column-${column.id}`)"
                @update:top-show="show => setTopShow(column.id, show)"
                @command="command => onColumnCommand(column, command)"
                @drop="onTaskDrop"
            />
            <li
                v-if="!readonly"
                class="h-9 shrink-0 cursor-pointer rounded bg-bg text-text-3 dark:bg-fill"
                :class="windowState.portrait ? 'w-[320px] first:ml-2.5 last:mr-2.5' : 'w-[300px] first:ml-[22px] last:mr-[22px]'"
            >
                <div v-if="addShow" class="flex h-9 items-center">
                    <DooInput
                        ref="addInput"
                        v-model="addName"
                        class="w-full [--input-height:36px]"
                        :placeholder="$L('列表名称，回车创建')"
                        clearable
                        @blur="onAddBlur"
                        @enter="submitAdd"
                        @clear="addShow = false"
                    />
                </div>
                <div v-else class="flex items-center px-3 leading-9" @click="openAdd">
                    <DooIcon :icon="Plus" class="pr-2 text-[16px]" />{{ $L('添加列表') }}
                </div>
            </li>
        </ul>
    </div>
</template>
