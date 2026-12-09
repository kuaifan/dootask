<script setup lang="ts">
/**
 * 表格版面的任务行（子任务行递归用自己）：名称、列表、优先级、负责人、到期 / 完成时间五列
 * - 列表、优先级点开直接改；子任务行不显示这两列
 * - 箭头展开子任务（先拉一次子任务），可以在子任务末尾快速添加；单独显示的子任务点箭头直接打开
 * - 顶层行按需渲染（不在可视区附近时只占同高的空行），子任务行总是渲染
 * - 新建的任务出现后滚到它并抖一下
 */
import {computed, inject, reactive, ref, watch} from 'vue'
import {ChevronRight, ListTree, MessageCircle, Paperclip, Text} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {latestTaskId, updateTask} from '@/task/actions'
import {taskBgColor} from '@/task/colors'
import {useCountdown} from '@/task/countdown'
import {useTaskPriorityStore} from '@/task/priority'
import type {DisplayTask} from '@/task/rules'
import {useTaskStore} from '@/task/store'
import TaskAddSimple from '@/task/TaskAddSimple.vue'
import TaskFlowTag from '@/task/TaskFlowTag.vue'
import TaskMenu from '@/task/TaskMenu.vue'
import TaskPriorityTag from '@/task/TaskPriorityTag.vue'
import type {Task} from '@/task/types'
import type {DropdownOption} from '@/ui/dropdown'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {dayjs} from '@/utils/dayjs'
import {useColumnStore} from '../columns'
import TableCustomFieldCell from '../fields/TableCustomFieldCell.vue'
import type {ProjectField} from '../fields/types'
import {PROJECT_PANEL, TABLE_LAZY} from './context'

defineOptions({name: 'TaskTableRows'})

const {list, group, parentId = 0, fastAdd = false, showCompleteAt = false, customColumns = []} = defineProps<{
    list: Array<Task | DisplayTask>
    /** 所在分组（同一任务可能出现在多个分组，按需渲染按分组区分） */
    group: string
    /** 子任务行时为主任务 ID */
    parentId?: number
    /** 末尾可以快速添加任务（我的任务、子任务） */
    fastAdd?: boolean
    /** 时间列显示完成时间（已完成分组） */
    showCompleteAt?: boolean
    /** 表格中展示的自定义字段列 */
    customColumns?: ProjectField[]
}>()

const hasCustom = computed(() => customColumns.length > 0)
const nameColClass = computed(() => (hasCustom.value ? 'min-w-[360px] flex-1' : 'max-w-1/2 shrink-0 basis-1/2'))
const stdColClass = computed(() => (hasCustom.value ? 'w-[120px] shrink-0' : 'max-w-[12.5%] shrink-0 basis-[12.5%]'))

const panel = inject(PROJECT_PANEL)!
const lazy = inject(TABLE_LAZY)!
const vLazy = lazy.vLazy
const taskStore = useTaskStore()
const columnStore = useColumnStore()
const priorityStore = useTaskPriorityStore()
const countdown = useCountdown()

const nested = computed(() => parentId > 0)
const readonly = computed(() => panel.readonly.value)

const opened = reactive(new Set<number>())
const loading = reactive(new Set<number>())

const lazyKey = (task: Task) => `${group}_${task.id}`
const rowVisible = (task: Task) => nested.value || lazy.visible(lazyKey(task))

const isSubTop = (task: Task | DisplayTask) => task.sub_top === true
const subMine = (task: Task | DisplayTask) => Array.isArray(task.sub_my) ? task.sub_my.length : 0
const owners = (task: Task) => (task.task_user ?? []).filter(({owner}) => owner === 1)

function subTasks(id: number): Task[] {
    return taskStore.tasks.filter(task => task.parent_id === id && !task.archived_at).sort((a, b) => a.id - b.id)
}

function hasSubIcon(task: Task | DisplayTask): boolean {
    return (!!task.sub_num && !isSubTop(task)) || (task.parent_id === 0 && fastAdd)
}

function openTask(task: Task) {
    runCommand('task.open', task.id)
}

async function toggleSub(task: Task | DisplayTask) {
    if (isSubTop(task)) {
        openTask(task)
        return
    }
    if (opened.has(task.id)) {
        opened.delete(task.id)
        return
    }
    if (loading.has(task.id)) {
        return
    }
    loading.add(task.id)
    try {
        await taskStore.loadForParent(task.id)
        opened.add(task.id)
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.delete(task.id)
    }
}

function columnName(id: number): string {
    return columnStore.columns.find(column => column.id === id)?.name ?? ''
}

function columnMenu(task: Task): DropdownOption[] {
    return columnStore.ofProject(task.project_id).map(({id, name}) => ({label: name, command: `column:${id}`, checked: id === task.column_id}))
}

function priorityMenu(task: Task): DropdownOption[] {
    return priorityStore.list.map(({name, color}, index) => ({label: name, color, command: `priority:${index}`, checked: name === task.p_name}))
}

function onCommand(task: Task, command: string) {
    if (readonly.value) {
        return
    }
    const [type, value] = command.split(':') as [string, string]
    let data: Record<string, unknown> | undefined
    if (type === 'column') {
        data = {column_id: Number(value)}
    } else {
        const item = priorityStore.list[Number(value)]
        data = item && {p_level: item.priority, p_name: item.name, p_color: item.color}
    }
    if (data) {
        updateTask({task_id: task.id, ...data}).catch(alertApiError)
    }
}

function openMenu(event: MouseEvent, task: Task) {
    if (!readonly.value) {
        runCommand('task.operation', {target: event.currentTarget as Element, task})
    }
}

function completeAtText(date: string): string {
    const time = dayjs(date)
    return time.year() === taskStore.now.year() ? time.format('MM-DD HH:mm') : time.format('YYYY-MM-DD')
}

function rowStyle(task: Task) {
    const bg = taskBgColor(task.color)
    return {
        backgroundColor: bg || undefined,
        borderBottomColor: bg || undefined,
        height: rowVisible(task) ? undefined : `${lazy.height(lazyKey(task), 49)}px`,
    }
}

// 新建的任务：滚过去抖一下
const rows = new Map<number, HTMLElement>()
const shakeId = ref(0)
let shakeTimer: ReturnType<typeof setTimeout> | undefined

function rowRef(id: number, el: unknown) {
    if (el instanceof HTMLElement) {
        rows.set(id, el)
    } else {
        rows.delete(id)
    }
}

watch(latestTaskId, id => {
    setTimeout(() => {
        const el = rows.get(id)
        if (!el) {
            return
        }
        el.scrollIntoView({block: 'nearest'})
        clearTimeout(shakeTimer)
        shakeId.value = id
        shakeTimer = setTimeout(() => shakeId.value = 0, 800)
    }, 300)
})
</script>

<template>
    <div :class="nested && 'relative before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:z-1 before:h-2 before:bg-linear-to-b before:from-project-subtask-shade before:to-transparent before:content-[\'\']'">
        <div v-for="item in list" :key="item.id" :ref="el => rowRef(item.id, el)" :class="shakeId === item.id && 'animate-shake'">
            <div
                v-lazy="lazyKey(item)"
                class="relative flex border-b border-project-table-line *:border-r *:border-project-table-line *:last:border-r-0"
                :class="nested ? 'bg-project-subtask-bg' : 'bg-surface'"
                :style="rowStyle(item)"
            >
                <template v-if="rowVisible(item)">
                    <em v-if="item.p_name && !nested" class="absolute top-0 -bottom-px left-0 w-[3px] border-r-0!" :style="{backgroundColor: item.p_color ?? undefined}" />
                    <!-- 名称 -->
                    <div class="flex items-start py-3 pr-3 leading-6" :class="[nameColClass, nested ? 'pl-14' : 'pl-[34px]']">
                        <DooIcon
                            v-if="hasSubIcon(item)"
                            :icon="ChevronRight"
                            class="mt-1 mr-1 -ml-5 size-4 shrink-0 cursor-pointer text-[16px] text-text-4 transition-transform duration-200"
                            :class="opened.has(item.id) && 'rotate-90'"
                            @click="toggleSub(item)"
                        />
                        <div v-if="!readonly" class="flex h-6 shrink-0 items-center">
                            <TaskMenu :task="item" />
                        </div>
                        <div
                            class="min-w-0 flex-1 cursor-pointer pr-[22px] pl-2 break-all"
                            :class="[item.complete_at ? 'text-text-4 line-through' : nested ? 'text-text-2' : 'text-text']"
                            @click="openTask(item)"
                        >
                            <TaskFlowTag
                                v-if="item.flow_item_name"
                                class="mt-[3px] mr-[3px] inline-block align-top"
                                :name="item.flow_item_name"
                                :status="item.flow_item_status"
                                :color="item.flow_item_color"
                                @click.stop="openMenu($event, item)"
                            />
                            <TaskFlowTag v-if="isSubTop(item)" class="mt-[3px] mr-[3px] inline-block align-top" :name="$L('子任务')" />
                            <TaskFlowTag v-if="subMine(item) > 0" class="mt-[3px] mr-[3px] inline-block align-top" :name="`+${subMine(item)}`" />
                            {{ item.name }}
                        </div>
                        <div class="ml-1 flex shrink-0 items-center text-[12px] text-text-4 *:ml-4 *:flex *:cursor-pointer *:items-center" @click="openTask(item)">
                            <div v-if="item.desc"><DooIcon :icon="Text" /></div>
                            <div v-if="item.file_num"><DooIcon :icon="Paperclip" /><em class="ml-1 not-italic">{{ item.file_num }}</em></div>
                            <div v-if="item.msg_num"><DooIcon :icon="MessageCircle" /><em class="ml-1 not-italic">{{ item.msg_num }}</em></div>
                            <div v-if="item.sub_num" @click.stop="toggleSub(item)"><DooIcon :icon="ListTree" /><em class="ml-1 not-italic">{{ item.sub_complete ?? 0 }}/{{ item.sub_num }}</em></div>
                        </div>
                    </div>
                    <!-- 列表 -->
                    <div class="flex items-center overflow-hidden px-3 py-2.5" :class="stdColClass">
                        <DooDropdown
                            v-if="!nested"
                            class="flex min-w-0 items-center"
                            placement="bottom"
                            :items="columnMenu(item)"
                            :max-height="320"
                            :disabled="readonly || isSubTop(item)"
                            @command="command => onCommand(item, String(command))"
                        >
                            <div class="cursor-pointer truncate">{{ columnName(item.column_id) }}</div>
                        </DooDropdown>
                    </div>
                    <!-- 优先级 -->
                    <div class="flex items-center overflow-hidden px-3 py-2.5" :class="stdColClass">
                        <DooDropdown
                            v-if="!nested"
                            class="flex min-w-0 items-center"
                            placement="bottom"
                            :items="priorityMenu(item)"
                            :disabled="readonly || isSubTop(item)"
                            @command="command => onCommand(item, String(command))"
                        >
                            <TaskPriorityTag class="cursor-pointer" :color="item.p_color">{{ item.p_name || $L('未设置') }}</TaskPriorityTag>
                        </DooDropdown>
                    </div>
                    <!-- 负责人 -->
                    <div class="flex items-center p-2" :class="stdColClass">
                        <ul class="flex h-8 min-w-0 cursor-pointer items-center overflow-hidden whitespace-nowrap" @click="openTask(item)">
                            <li v-for="user in owners(item).slice(0, 3)" :key="user.userid" class="flex max-w-full min-w-0 items-center not-first:-ml-1.5">
                                <!-- flex 包一层：头像根是 inline-flex，直接放块级里会多出行高，描边变成椭圆 -->
                                <span class="flex shrink-0 rounded-full border-2" :class="nested ? 'border-project-subtask-bg' : 'border-surface'" :style="item.color ? {borderColor: taskBgColor(item.color)} : undefined">
                                    <UserAvatar :userid="user.userid" :size="28" />
                                </span>
                                <UserName v-if="owners(item).length === 1" class="ml-1 truncate" :userid="user.userid" />
                            </li>
                            <li v-if="!readonly && owners(item).length === 0" class="flex h-8 items-center">
                                <DooButton type="primary" size="small" @click.stop="runCommand('task.receive', item.id)">{{ $L('领取任务') }}</DooButton>
                            </li>
                        </ul>
                    </div>
                    <!-- 到期 / 完成时间 -->
                    <div class="flex items-center px-3 py-2.5" :class="stdColClass">
                        <div
                            v-if="!item.complete_at && item.end_at"
                            v-tooltip="item.end_at"
                            class="cursor-pointer truncate"
                            :class="(item.overdue || item.today) && ['rounded-[3px] border px-1 text-[13px] text-on-accent', item.overdue ? 'border-danger bg-danger font-semibold' : 'border-warning bg-warning font-medium']"
                            @click="openTask(item)"
                        >
                            {{ countdown(item.end_at) }}
                        </div>
                        <div v-else-if="showCompleteAt && item.complete_at" class="truncate" :title="item.complete_at">{{ completeAtText(item.complete_at) }}</div>
                    </div>
                    <!-- 自定义字段列 -->
                    <div
                        v-for="field in customColumns"
                        :key="field.id"
                        class="flex w-[140px] shrink-0 items-center overflow-hidden px-1.5 py-2 text-[13px]"
                    >
                        <TableCustomFieldCell
                            v-if="!nested && item.parent_id === 0"
                            :task="item"
                            :field
                            :readonly
                            @open="openTask(item)"
                        />
                    </div>
                </template>
            </div>
            <TaskTableRows
                v-if="opened.has(item.id)"
                :list="subTasks(item.id)"
                :group="group"
                :parent-id="item.id"
                :fast-add="!readonly && item.parent_id === 0 && fastAdd"
                :custom-columns="customColumns"
            />
        </div>
        <div v-if="!readonly && (fastAdd || nested)" :class="nested && '[&>div]:bg-project-subtask-bg [&>div>div:first-child]:pl-14!'">
            <TaskAddSimple :parent-id="parentId" :project-id="panel.project.value.id" :custom-column-count="customColumns.length" row-mode />
        </div>
    </div>
</template>
