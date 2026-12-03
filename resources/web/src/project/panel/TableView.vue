<script setup lang="ts">
/**
 * 表格版面：表头（优先级、到期时间可排序）+ 各分组（可折叠，显示哪些分组见 TableGroupDropdown）
 * - 我的任务带子任务合并显示，末尾可以快速添加
 * - 排序只在本次打开有效，默认按到期时间
 * - 新勾选的分组滚到可视区
 */
import {computed, inject, nextTick, provide, ref, useTemplateRef, watch} from 'vue'
import {ChevronDown, ChevronUp} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {mergeSubTasks} from '@/task/rules'
import {useTaskStore} from '@/task/store'
import type DooScrollbar from '@/ui/DooScrollbar.vue'
import {useProjectParameterStore} from '../parameters'
import {PROJECT_PANEL, TABLE_LAZY} from './context'
import {useLazyRender} from './lazy-render'
import {normalizeTableGroups, TABLE_GROUPS, tableGroupTasks, type TableGroupKey, type TableSort, type TableSortField} from './table-groups'
import {useTableGroupInput} from './table-input'
import TaskTableRows from './TaskTableRows.vue'

const panel = inject(PROJECT_PANEL)!
const parameters = useProjectParameterStore()
const taskStore = useTaskStore()
const scroll = useTemplateRef<InstanceType<typeof DooScrollbar>>('scroll')

const lazy = useLazyRender(() => scroll.value?.scrollElement)
provide(TABLE_LAZY, lazy)

const sort = ref<TableSort>({field: 'end_at', type: 'desc'})
const input = useTableGroupInput(() => sort.value)
const readonly = computed(() => panel.readonly.value)
const selected = computed(() => normalizeTableGroups(panel.parameter.value.tableGroups))

const groups = computed(() => TABLE_GROUPS.filter(group => selected.value.includes(group.key)).map(group => {
    const tasks = tableGroupTasks(group, input.value)
    return {
        ...group,
        count: tasks.length,
        rows: group.key === 'my' ? mergeSubTasks(tasks, taskStore.find) : tasks,
        expanded: panel.parameter.value[group.expandKey],
    }
}))

function onSort(field: TableSortField) {
    sort.value = {field, type: sort.value.type === 'desc' ? 'asc' : 'desc'}
}

function toggleGroup(key: (typeof TABLE_GROUPS)[number]['expandKey']) {
    parameters.toggle(panel.project.value.id, key)
}

// 新勾选的分组滚到可视区
watch(selected, async (next, prev) => {
    const added = next.find(key => !prev.includes(key))
    if (!added) {
        return
    }
    await nextTick()
    scroll.value?.scrollElement?.querySelector<HTMLElement>(`[data-table-group="${added satisfies TableGroupKey}"]`)?.scrollIntoView({block: 'nearest', behavior: 'smooth'})
})

const blockClass = computed(() => [
    'mb-3 overflow-hidden rounded-[5px] border border-project-table-line [&>:last-child]:-mb-px',
    windowState.portrait ? 'mx-6 min-w-[720px]' : 'mx-8 min-w-[800px]',
])
/** 表头后四列，可排序的带 field */
const HEADS: ReadonlyArray<{label: string, field?: TableSortField}> = [
    {label: '列表'},
    {label: '优先级', field: 'level'},
    {label: '负责人'},
    {label: '到期时间', field: 'end_at'},
]
const ARROWS = [{type: 'asc', icon: ChevronUp}, {type: 'desc', icon: ChevronDown}] as const

const rowClass = 'relative flex border-b border-project-table-line bg-surface *:flex *:items-center *:border-r *:border-project-table-line *:last:border-r-0'
const mainCell = 'max-w-1/2 shrink-0 basis-1/2'
const cell = 'max-w-[12.5%] shrink-0 basis-[12.5%]'
</script>

<template>
    <DooScrollbar ref="scroll" x class="mt-[18px] min-h-0 flex-1">
        <!-- 表头 -->
        <div :class="blockClass">
            <div :class="rowClass" class="text-[13px] font-medium text-text-3 *:px-3 *:py-2">
                <div :class="mainCell" class="pl-8!"><span class="truncate"># {{ $L('任务名称') }}</span></div>
                <div v-for="head in HEADS" :key="head.label" :class="cell">
                    <span v-if="!head.field" class="truncate">{{ $L(head.label) }}</span>
                    <div v-else class="flex max-w-full cursor-pointer items-center" @click="onSort(head.field)">
                        <span class="max-w-[calc(100%-14px)] truncate">{{ $L(head.label) }}</span>
                        <span class="relative -mt-px ml-px inline-block h-3 w-3.5 shrink-0 overflow-hidden">
                            <span
                                v-for="arrow in ARROWS"
                                :key="arrow.type"
                                class="absolute block h-1.5 w-3.5 overflow-hidden transition-colors"
                                :class="[arrow.type === 'asc' ? 'top-0' : 'bottom-0', sort.field === head.field && sort.type === arrow.type ? 'text-primary' : 'text-text-4']"
                            >
                                <DooIcon :icon="arrow.icon" :stroke-width="3" class="-mt-1 block size-3.5 text-[14px]" />
                            </span>
                        </span>
                    </div>
                </div>
            </div>
        </div>
        <!-- 分组 -->
        <div v-for="group in groups" :key="group.key" :data-table-group="group.key" :class="blockClass" class="transition-shadow duration-300 hover:shadow-[0_0_10px_color-mix(in_srgb,var(--color-info)_14%,transparent)]">
            <div :class="rowClass" class="*:px-3 *:py-2.5">
                <div :class="mainCell" class="pl-3.5! text-[14px] font-medium text-text">
                    <DooIcon
                        :icon="ChevronDown"
                        class="cursor-pointer text-[12px] transition-transform duration-300"
                        :class="!group.expanded && '-rotate-90'"
                        @click="toggleGroup(group.expandKey)"
                    />
                    <span class="truncate pl-[18px]">{{ $L(group.title) }}</span>
                    <span class="shrink-0 pl-1.5 text-text-3">({{ group.count }})</span>
                </div>
                <div :class="cell" />
                <div :class="cell" />
                <div :class="cell" />
                <div :class="cell"><span v-if="group.key === 'completed' && group.expanded" class="truncate">{{ $L('完成时间') }}</span></div>
            </div>
            <template v-if="group.expanded">
                <TaskTableRows :list="group.rows" :group="group.key" :fast-add="group.key === 'my'" :show-complete-at="group.key === 'completed'" />
                <div v-if="group.count === 0 && (group.key !== 'my' || readonly)" class="border-b border-project-table-line bg-surface p-4 text-center text-text-2">{{ $L('暂无任务') }}</div>
            </template>
        </div>
    </DooScrollbar>
</template>
