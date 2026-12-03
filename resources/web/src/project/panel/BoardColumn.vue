<script setup lang="ts">
/**
 * 看板的一列：列头（名称、可见任务数、菜单、顶部添加）+ 可拖动的任务卡片 + 底部添加
 * - 任务可以拖到别的列（group task），已完成的不能拖
 * - 松手后先把 DOM 放回原处再发 drop，顺序由看板读完各列 DOM 后按数据更新
 * - 卡片按需渲染：列在看板可视区内、卡片在列的可视区附近才渲染
 */
import {computed, inject, onBeforeUnmount, onMounted, useTemplateRef, watch} from 'vue'
import Sortable from 'sortablejs'
import {Archive, Ellipsis, Pencil, Plus, Trash2} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {DEFAULT_SWATCH} from '@/task/colors'
import type {DisplayTask} from '@/task/rules'
import TaskAddSimple from '@/task/TaskAddSimple.vue'
import type DooScrollbar from '@/ui/DooScrollbar.vue'
import type {DropdownOption} from '@/ui/dropdown'
import type {ProjectColumn} from '../columns'
import BoardCard from './BoardCard.vue'
import {COLUMN_COLORS, type ColumnCommand} from './board'
import {PROJECT_PANEL} from './context'
import {useLazyRender} from './lazy-render'

const {column, tasks, readonly, dragDisabled, loading, topShow, visible} = defineProps<{
    column: ProjectColumn
    tasks: DisplayTask[]
    readonly: boolean
    dragDisabled: boolean
    loading: boolean
    /** 顶部添加任务的输入框 */
    topShow: boolean
    /** 列在看板可视区内 */
    visible: boolean
}>()

const emit = defineEmits<{
    'command': [command: ColumnCommand]
    'update:topShow': [show: boolean]
    /** 任务拖动结束：看板读完各列 DOM 顺序后调 revert 复原 */
    'drop': [revert: () => void]
}>()

const panel = inject(PROJECT_PANEL)!
const scroll = useTemplateRef<InstanceType<typeof DooScrollbar>>('scroll')
const list = useTemplateRef<HTMLElement>('list')
const lazy = useLazyRender(() => scroll.value?.scrollElement)
const vLazy = lazy.vLazy

const count = computed(() => tasks.filter(task => !panel.taskHidden(task)).length)

const menuItems = computed<DropdownOption[]>(() => [
    {label: $L('修改'), icon: Pencil, command: 'title'},
    {label: $L('归档'), icon: Archive, command: 'archive'},
    {label: $L('删除'), icon: Trash2, command: 'remove', danger: true},
    ...COLUMN_COLORS.map((item, index) => ({
        label: $L(item.name),
        color: item.color || DEFAULT_SWATCH,
        command: `color:${item.color}`,
        checked: item.color === (column.color || ''),
        divided: index === 0,
    })),
])

let sortable: Sortable | undefined
let dragNext: Node | null = null

onMounted(() => {
    sortable = Sortable.create(list.value!, {
        group: 'task',
        animation: 150,
        draggable: 'li[data-task-id]',
        filter: '[data-complete]',
        preventOnFilter: false,
        disabled: dragDisabled,
        onStart: ({item}) => {
            dragNext = item.nextSibling
        },
        onAdd: ({item}) => {
            // 拖进来的任务就在眼前，直接渲染，不先闪占位
            lazy.show(item.dataset['taskId'] ?? '')
        },
        onEnd: ({item, from, to, oldIndex, newIndex}) => {
            const next = dragNext
            dragNext = null
            if (from === to && oldIndex === newIndex) {
                return
            }
            emit('drop', () => from.insertBefore(item, next))
        },
    })
})

watch(() => dragDisabled, value => sortable?.option('disabled', value))

onBeforeUnmount(() => sortable?.destroy())
</script>

<template>
    <li :data-column-id="column.id" class="flex h-full shrink-0 flex-col" :class="windowState.portrait ? 'w-[320px] first:ml-2.5 last:mr-2.5' : 'w-[300px] first:ml-[22px] last:mr-[22px]'">
        <div
            data-column-handle
            class="mx-2.5 flex items-center rounded px-2.5 py-[7px]"
            :class="column.color ? 'text-on-accent' : 'bg-bg text-text dark:bg-fill'"
            :style="column.color ? {backgroundColor: column.color} : undefined"
        >
            <div class="flex min-w-0 flex-1 items-center">
                <span v-tooltip.overflow class="truncate text-[15px] font-medium">{{ column.name }}</span>
                <em class="shrink-0 pl-1.5 text-[14px] not-italic" :class="column.color ? 'text-on-accent/60' : 'text-text-3'">({{ count }})</em>
            </div>
            <div v-if="loading" class="ml-4 flex size-6 items-center justify-center">
                <DooSpin />
            </div>
            <div
                v-else-if="!readonly"
                class="ml-4 flex items-center text-[16px]"
                :class="column.color ? 'text-on-accent/50 [&>*:hover]:text-on-accent/90' : 'text-text-4 [&>*:hover]:text-text-3'"
            >
                <DooDropdown :items="menuItems" :max-height="400" @command="command => emit('command', command as ColumnCommand)">
                    <span class="flex size-6 cursor-pointer items-center justify-center"><DooIcon :icon="Ellipsis" /></span>
                </DooDropdown>
                <span class="flex h-6 cursor-pointer items-center justify-center px-1" @click="emit('update:topShow', true)"><DooIcon :icon="Plus" /></span>
            </div>
        </div>
        <DooScrollbar ref="scroll" class="min-h-0 flex-1">
            <div v-if="!readonly && topShow" class="mx-2.5 mt-4 cursor-default rounded-xl bg-surface">
                <TaskAddSimple :column-id="column.id" :project-id="column.project_id" add-top auto-active @close="emit('update:topShow', false)" />
            </div>
            <ul ref="list" class="pb-4">
                <BoardCard
                    v-for="task in tasks"
                    :key="task.id"
                    v-lazy="String(task.id)"
                    :task="task"
                    :readonly="readonly"
                    :hidden="panel.taskHidden(task)"
                    :visible="visible && lazy.visible(String(task.id))"
                    :height="lazy.height(String(task.id), task.complete_at ? 46 : 146)"
                />
                <li v-if="!readonly" class="mx-2.5 mt-4 cursor-default rounded-xl bg-surface">
                    <TaskAddSimple :column-id="column.id" :project-id="column.project_id" />
                </li>
            </ul>
        </DooScrollbar>
    </li>
</template>
