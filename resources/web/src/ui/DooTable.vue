<script setup lang="ts" generic="T extends object">
/**
 * 表格：原生 table，没声明宽度的列由浏览器按内容分配；表头吸顶，给了 height / max-height 时内容区内部滚动
 * 排序、勾选、拖动列宽的状态由 TanStack Table 管，渲染自己写；列定义见 table.ts 的 TableColumn
 *
 * <DooTable :columns="columns" :data="rows" selectable v-model:selection="keys" v-model:sort="sort" :max-height="400">
 *     <template #cell-name="{row}"><b>{{ row.name }}</b></template>
 *     <template #header-size>{{ $L('大小') }}</template>
 * </DooTable>
 *
 * - 单元格默认显示列的值（column.value(row)，没有则 row[key]）；#cell-key 自定义单元格，#header-key 自定义表头，#empty 自定义无数据
 * - row-key 为行的唯一字段（默认 id，没有时用下标）；selection、current 都存这个值
 * - selectable 时最前面加勾选列：v-model:selection 为勾选行的 key（数据变化后不在数据里的自动去掉），row-disabled(row) 为 true 的行不可勾选；
 *   按住 Shift 点勾选框可连选一段
 * - sortable 列点表头在 升序 → 降序 → 不排序 间切换，v-model:sort 为 {key, order} 或 null，初始排序直接给初值
 * - highlight-row 时点击行把 v-model:current 设为该行 key 并高亮；current 也可由使用方直接设（如右键菜单打开时标出对应行）
 * - row-class(row, index) 返回行的 class
 * - fill：铺满父级（父级为 flex 纵向布局）剩余高度，内容区内部滚动
 * - plain：放在气泡等浮层里用，去掉外框和底色与浮层连成一片，表头、加载遮罩改用浮层底色
 *
 * 事件：row-click(row, event)（点勾选列不触发）、row-contextmenu(row, event)、scroll(event)
 */
import {computed, watch} from 'vue'
import {
    columnResizingFeature,
    columnSizingFeature,
    createSortedRowModel,
    rowSelectionFeature,
    rowSortingFeature,
    tableFeatures,
    useTable,
    type ColumnDef,
    type Row,
    type RowSelectionState,
    type SortingState,
    type Updater,
} from '@tanstack/vue-table'
import {ArrowDown, ArrowUp, ArrowUpDown} from 'lucide-vue-next'
import DooCheckbox from './DooCheckbox.vue'
import DooIcon from './DooIcon.vue'
import DooSpin from './DooSpin.vue'
import {cellValue, cellWidthStyle, compareValue, cssSize, RESIZE_MIN_WIDTH, type TableColumn, type TableRowKey, type TableSort} from './table'
import {$L} from '@/i18n'

const {rowKey = 'id', size = 'default', ...props} = defineProps<{
    columns: TableColumn<T>[]
    data: T[]
    rowKey?: string
    selectable?: boolean
    rowDisabled?: (row: T) => boolean
    highlightRow?: boolean
    rowClass?: (row: T, index: number) => unknown
    /** 数字为 px */
    height?: number | string
    maxHeight?: number | string
    fill?: boolean
    stripe?: boolean
    plain?: boolean
    size?: 'default' | 'small'
    loading?: boolean
    /** 默认「暂无数据」 */
    emptyText?: string
}>()

const selection = defineModel<TableRowKey[]>('selection', {default: () => []})
const sort = defineModel<TableSort | null>('sort', {default: null})
const current = defineModel<TableRowKey | null>('current', {default: null})

const emit = defineEmits<{
    'row-click': [row: T, event: MouseEvent]
    'row-contextmenu': [row: T, event: MouseEvent]
    'scroll': [event: Event]
}>()

defineSlots<{
    [name: `cell-${string}`]: ((props: {row: T, index: number, value: unknown}) => unknown) | undefined
    [name: `header-${string}`]: ((props: {column: TableColumn<T>}) => unknown) | undefined
    empty?(): unknown
}>()

const features = tableFeatures({
    rowSortingFeature,
    rowSelectionFeature,
    columnSizingFeature,
    columnResizingFeature,
    sortedRowModel: createSortedRowModel(),
})

function keyOf(row: T, index: number): TableRowKey {
    const value = (row as Record<string, unknown>)[rowKey]
    return typeof value === 'string' || typeof value === 'number' ? value : index
}

const columnDefs = computed(() => props.columns.map((column): ColumnDef<typeof features, T> => {
    const compare = column.sortable
    return {
        id: column.key,
        accessorFn: row => cellValue(row, column),
        enableSorting: !!compare,
        sortFn: typeof compare === 'function'
            ? (a, b) => compare(a.original, b.original)
            : (a, b, id) => compareValue(a.getValue(id), b.getValue(id)),
        sortUndefined: false,
        enableResizing: !!column.resizable,
        minSize: Math.max(RESIZE_MIN_WIDTH, column.minWidth ?? 0),
        maxSize: column.maxWidth,
    }
}))

const columnMap = computed(() => new Map(props.columns.map(column => [column.key, column])))

function update<S>(updater: Updater<S>, old: S): S {
    return typeof updater === 'function' ? (updater as (old: S) => S)(old) : updater
}

const sorting = computed<SortingState>(() => sort.value ? [{id: sort.value.key, desc: sort.value.order === 'desc'}] : [])
const rowSelection = computed<RowSelectionState>(() => Object.fromEntries(selection.value.map(key => [String(key), true])))

const table = useTable({
    features,
    columns: columnDefs,
    data: computed(() => props.data),
    getRowId: (row: T, index: number) => String(keyOf(row, index)),
    state: computed(() => ({sorting: sorting.value, rowSelection: rowSelection.value})),
    sortDescFirst: false,
    enableMultiSort: false,
    enableRowSelection: (row: Row<typeof features, T>) => !props.rowDisabled?.(row.original),
    isRowRangeSelectionEvent: (event: unknown) => !!(event as {shiftKey?: boolean}).shiftKey,
    columnResizeMode: 'onChange',
    onSortingChange: updater => {
        const [first] = update(updater, sorting.value)
        sort.value = first ? {key: first.id, order: first.desc ? 'desc' : 'asc'} : null
    },
    onRowSelectionChange: updater => {
        const next = update(updater, rowSelection.value)
        // 按数据顺序输出，顺带去掉不在数据里的 key
        selection.value = props.data.map(keyOf).filter(key => next[String(key)])
    },
})

const rows = computed(() => table.getRowModel().rows)
const headers = computed(() => table.getHeaderGroups()[0]?.headers ?? [])
const resized = computed(() => table.atoms.columnSizing.get())

const selectableRows = computed(() => rows.value.filter(row => row.getCanSelect()))
const allSelected = computed(() => selectableRows.value.length > 0 && selectableRows.value.every(row => row.getIsSelected()))
const someSelected = computed(() => selectableRows.value.some(row => row.getIsSelected()))

// 数据变了：勾选里去掉已不在的行，高亮的行不在了也取消
watch(() => props.data, data => {
    const keys = new Set(data.map(keyOf))
    if (selection.value.some(key => !keys.has(key))) {
        selection.value = selection.value.filter(key => keys.has(key))
    }
    if (current.value !== null && !keys.has(current.value)) {
        current.value = null
    }
})

// 列定义换了，拖动调整过的列宽作废
watch(() => props.columns, () => table.resetColumnSizing(true))

function columnOf(id: string): TableColumn<T> {
    return columnMap.value.get(id)!
}

function resizedWidth(id: string): number | undefined {
    return id in resized.value ? table.getColumn(id)?.getSize() : undefined
}

function headStyle(id: string) {
    const width = resizedWidth(id) ?? columnOf(id).width
    return width ? {width: `${width}px`} : undefined
}

function sortIcon(id: string) {
    const order = table.getColumn(id)?.getIsSorted()
    return order === 'asc' ? ArrowUp : order === 'desc' ? ArrowDown : ArrowUpDown
}

function ariaSort(id: string) {
    const order = table.getColumn(id)?.getIsSorted()
    return order === 'asc' ? 'ascending' : order === 'desc' ? 'descending' : undefined
}

function toggleSort(id: string) {
    table.getColumn(id)?.toggleSorting()
}

function toggleAll() {
    table.toggleAllRowsSelected(!allSelected.value)
}

// Shift：DooCheckbox 只发 update，按键状态从点击事件的捕获阶段先记下
let shiftKey = false

function rememberShift(event: MouseEvent) {
    shiftKey = event.shiftKey
}

function toggleRow(row: Row<typeof features, T>, checked: boolean) {
    row.getToggleSelectedHandler()({target: {checked}, shiftKey})
}

function startResize(event: MouseEvent, id: string) {
    const th = (event.currentTarget as HTMLElement).parentElement!
    const header = headers.value.find(item => item.id === id)
    if (!header) {
        return
    }
    // 先把当前实际宽度写进状态，拖动从这个宽度起算
    table.setColumnSizing(old => ({...old, [id]: th.offsetWidth}))
    header.getResizeHandler()(event)
    const body = document.body.style
    body.cursor = 'col-resize'
    body.userSelect = 'none'
    document.addEventListener('mouseup', () => {
        body.cursor = ''
        body.userSelect = ''
    }, {once: true})
}

function onRowClick(row: T, index: number, event: MouseEvent) {
    if ((event.target as HTMLElement).closest('[data-selection]')) {
        return
    }
    if (props.highlightRow) {
        current.value = keyOf(row, index)
    }
    emit('row-click', row, event)
}

const scrollStyle = computed(() => ({height: cssSize(props.height), maxHeight: cssSize(props.maxHeight)}))
const small = computed(() => size === 'small')
const ALIGN = {left: 'text-left', center: 'text-center', right: 'text-right'}
// 表头内层是带最小宽度的 inline-flex，标题在里面也要按列的对齐方式摆
const JUSTIFY = {left: 'justify-start', center: 'justify-center', right: 'justify-end'}
const cellPadding = computed(() => small.value ? 'px-3 py-1.5' : 'px-4 py-2')
/** 表头吸顶，要用不透明的底色挡住滚过去的行 */
const headBg = computed(() => props.plain ? 'bg-surface-overlay' : 'bg-surface-2')
</script>

<template>
    <div
        class="relative max-w-full overflow-hidden text-text"
        :class="[plain ? '' : 'rounded-(--radius-block) border border-separator bg-surface', small ? 'text-[13px]' : 'text-[14px]', fill && 'flex min-h-0 flex-1 flex-col']"
    >
        <div class="overflow-auto" :class="fill && 'min-h-0 flex-1'" :style="scrollStyle" @scroll="emit('scroll', $event)">
            <table class="w-full border-separate border-spacing-0">
                <thead>
                    <tr>
                        <th
                            v-if="selectable"
                            class="sticky top-0 z-2 w-12 border-b border-separator p-0 text-left align-middle"
                            :class="[headBg, small ? 'h-9' : 'h-11']"
                        >
                            <div class="box-border flex pr-1 leading-none" :class="cellPadding">
                                <DooCheckbox
                                    :model-value="allSelected"
                                    :indeterminate="!allSelected && someSelected"
                                    :disabled="selectableRows.length === 0"
                                    :aria-label="$L('全选')"
                                    @update:model-value="toggleAll"
                                />
                            </div>
                        </th>
                        <th
                            v-for="header in headers"
                            :key="header.id"
                            class="group/th sticky top-0 z-2 border-b border-separator p-0 align-middle font-medium whitespace-nowrap text-text-2"
                            :class="[
                                headBg,
                                ALIGN[columnOf(header.id).align ?? 'left'],
                                small ? 'h-9' : 'h-11',
                                header.column.getCanSort() && 'cursor-pointer select-none hover:text-text',
                            ]"
                            :style="headStyle(header.id)"
                            :aria-sort="ariaSort(header.id)"
                            @click="header.column.getCanSort() && toggleSort(header.id)"
                        >
                            <div
                                class="box-border inline-flex max-w-full items-center gap-1 align-middle leading-5 wrap-normal"
                                :class="[cellPadding, JUSTIFY[columnOf(header.id).align ?? 'left']]"
                                :style="cellWidthStyle(columnOf(header.id), resizedWidth(header.id), false)"
                            >
                                <slot :name="`header-${header.id}`" :column="columnOf(header.id)">
                                    <span>{{ columnOf(header.id).title }}</span>
                                </slot>
                                <DooIcon
                                    v-if="header.column.getCanSort()"
                                    :icon="sortIcon(header.id)"
                                    class="shrink-0 text-[13px]"
                                    :class="header.column.getIsSorted() ? 'text-primary' : 'text-text-4'"
                                />
                            </div>
                            <span
                                v-if="header.column.getCanResize()"
                                class="absolute top-0 -right-1 z-1 h-full w-2 cursor-col-resize touch:hidden after:absolute after:inset-y-3 after:left-[3px] after:w-0.5 after:rounded-[1px] after:transition-colors after:duration-150 group-hover/th:after:bg-separator group-hover/th:hover:after:bg-primary"
                                @click.stop
                                @mousedown.stop.prevent="startResize($event, header.id)"
                            />
                        </th>
                    </tr>
                </thead>
                <tbody>
                    <tr
                        v-for="(row, index) in rows"
                        :key="row.id"
                        class="last:*:border-b-0"
                        :class="[
                            current !== null && keyOf(row.original, row.index) === current
                                ? '*:bg-primary-soft'
                                : [stripe && 'even:*:bg-surface-2', 'hover:*:bg-fill-hover'],
                            rowClass?.(row.original, index),
                        ]"
                        @click="onRowClick(row.original, row.index, $event)"
                        @contextmenu="emit('row-contextmenu', row.original, $event)"
                    >
                        <td
                            v-if="selectable"
                            data-selection
                            class="border-b border-separator p-0 align-middle"
                            :class="small ? 'h-10' : 'h-12'"
                            @click.capture="rememberShift"
                        >
                            <div class="box-border flex pr-1 leading-none" :class="cellPadding">
                                <DooCheckbox
                                    :model-value="row.getIsSelected()"
                                    :disabled="!row.getCanSelect()"
                                    @update:model-value="toggleRow(row, !!$event)"
                                />
                            </div>
                        </td>
                        <td
                            v-for="cell in row.getAllCells()"
                            :key="cell.id"
                            class="border-b border-separator p-0 align-middle"
                            :class="[ALIGN[columnOf(cell.column.id).align ?? 'left'], small ? 'h-10' : 'h-12']"
                        >
                            <div
                                class="box-border leading-5"
                                :class="[
                                    cellPadding,
                                    columnOf(cell.column.id).ellipsis
                                        ? 'truncate'
                                        : columnOf(cell.column.id).width ? 'wrap-normal' : 'wrap-anywhere',
                                ]"
                                :style="cellWidthStyle(columnOf(cell.column.id), resizedWidth(cell.column.id), true)"
                            >
                                <slot :name="`cell-${cell.column.id}`" :row="row.original" :index="index" :value="cell.getValue()">
                                    {{ cell.getValue() }}
                                </slot>
                            </div>
                        </td>
                    </tr>
                    <tr v-if="rows.length === 0">
                        <td :colspan="headers.length + (selectable ? 1 : 0)" class="h-24 p-0 text-center align-middle text-text-3">
                            <slot v-if="!loading" name="empty">{{ emptyText || $L('暂无数据') }}</slot>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <DooSpin v-if="loading" fix :class="plain && 'bg-surface-overlay!'" />
    </div>
</template>
