<script setup lang="ts">
/**
 * 日历面板（只在 DooDatePicker 里用）：按月显示日期格子（周日开头），点标题切到选月份、再点切到选年份
 *
 * - v-model 为已选的日期（dayjs 数组）：单选 [日期]；range 时 [开始] 或 [开始, 结束]，只选了开始时随鼠标预览区间
 * - double 时并排显示相邻两个月（其他月的日期不显示）
 * - 用户点了日期发 pick（v-model 已更新）；键盘：方向键移日期、PageUp / PageDown 翻月、回车选中
 */
import {computed, ref, shallowRef} from 'vue'
import {
    CalendarCell, CalendarCellTrigger, CalendarGrid, CalendarGridBody, CalendarGridHead, CalendarGridRow, CalendarHeadCell, CalendarNext, CalendarPrev, CalendarRoot,
    RangeCalendarCell, RangeCalendarCellTrigger, RangeCalendarGrid, RangeCalendarGridBody, RangeCalendarGridHead, RangeCalendarGridRow, RangeCalendarHeadCell, RangeCalendarNext, RangeCalendarPrev, RangeCalendarRoot,
    type DateRange,
} from 'reka-ui'
import {today, getLocalTimeZone, type DateValue} from '@internationalized/date'
import {ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight} from 'lucide-vue-next'
import DooIcon from './DooIcon.vue'
import {fromCalendarDate, LOCALE, monthShort, monthTitle, toCalendarDate, yearTitle} from './date'
import {$L} from '@/i18n'
import type {Dayjs} from '@/utils/dayjs'

const {range = false, double = false, narrow = false, ...props} = defineProps<{
    range?: boolean
    double?: boolean
    /** 放在底部面板里：格子更大、撑满宽度 */
    narrow?: boolean
    disabledDate?: (date: Date) => boolean
}>()

const model = defineModel<Dayjs[]>({required: true})

const emit = defineEmits<{
    pick: []
}>()

// 单选和范围用 Reka 两套结构相同的组件
const parts = computed(() => range
    ? {Root: RangeCalendarRoot, Grid: RangeCalendarGrid, Head: RangeCalendarGridHead, Body: RangeCalendarGridBody, Row: RangeCalendarGridRow, HeadCell: RangeCalendarHeadCell, Cell: RangeCalendarCell, Trigger: RangeCalendarCellTrigger, Prev: RangeCalendarPrev, Next: RangeCalendarNext}
    : {Root: CalendarRoot, Grid: CalendarGrid, Head: CalendarGridHead, Body: CalendarGridBody, Row: CalendarGridRow, HeadCell: CalendarHeadCell, Cell: CalendarCell, Trigger: CalendarCellTrigger, Prev: CalendarPrev, Next: CalendarNext})

const mode = ref<'date' | 'month' | 'year'>('date')
// 左侧（或唯一）显示的月份
const placeholder = shallowRef<DateValue>(today(getLocalTimeZone()))
const now = today(getLocalTimeZone())

// parts.Root 是两种组件的联合，模板按两者的 props 交集检查，这里标成交集类型
const rekaValue = computed(() => {
    const [start, end] = model.value.map(toCalendarDate)
    return (range ? {start, end} : start) as DateValue & DateRange
})

function onRekaUpdate(value: DateValue | DateRange | undefined) {
    if (!value) {
        return
    }
    if (range) {
        const {start, end} = value as DateRange
        model.value = [start, end].filter((date): date is DateValue => !!date).map(fromCalendarDate)
    } else {
        model.value = [fromCalendarDate(value as DateValue)]
    }
    emit('pick')
}

const isDateDisabled = computed(() => props.disabledDate && ((date: DateValue) => props.disabledDate!(fromCalendarDate(date).toDate())))

const decadeStart = computed(() => Math.floor(placeholder.value.year / 12) * 12)

const monthCells = computed(() => Array.from({length: 12}, (_, i) => {
    const month = placeholder.value.set({month: i + 1, day: 1})
    const current = model.value[0]
    return {
        key: i,
        text: monthShort(month),
        current: !!current && current.year() === month.year && current.month() === i,
        today: now.year === month.year && now.month === i + 1,
        pick: () => {
            placeholder.value = month
            mode.value = 'date'
        },
    }
}))

const yearCells = computed(() => Array.from({length: 12}, (_, i) => {
    const year = decadeStart.value + i
    const current = model.value[0]
    return {
        key: year,
        text: String(year),
        current: !!current && current.year() === year,
        today: now.year === year,
        pick: () => {
            placeholder.value = placeholder.value.set({year})
            mode.value = 'month'
        },
    }
}))

function shift(months: number) {
    placeholder.value = placeholder.value.add({months})
}

/** 显示某个日期所在的月份，回到选日期 */
function reveal(date: Dayjs | undefined) {
    placeholder.value = date ? toCalendarDate(date) : today(getLocalTimeZone())
    mode.value = 'date'
}

defineExpose({reveal})

const NAV = 'flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-[6px] text-[16px] text-text-3 transition-colors duration-200 hover:bg-fill-hover hover:text-text touch:active:bg-fill'
const TITLE = 'flex h-7 flex-1 cursor-pointer items-center justify-center rounded-[6px] font-medium transition-colors duration-200 hover:bg-fill-hover touch:active:bg-fill'

// 日期格子撑满一格，里面的圆是日期；区间底色画在格子上，首尾只画半边
const dayClass = computed(() => [
    'group/day relative flex cursor-pointer items-center justify-center tabular-nums text-text outline-none',
    narrow ? 'h-11 text-[15px]' : 'h-8 text-[13px] touch:h-10 touch:text-[15px]',
    'data-outside-view:text-text-4 data-disabled:cursor-not-allowed data-disabled:text-text-4',
    double && 'data-outside-view:invisible',
    range && [
        'before:absolute before:inset-x-0 before:inset-y-0.5',
        'data-selected:before:bg-primary-soft data-selection-start:before:left-1/2 data-selection-end:before:right-1/2',
        'data-highlighted:before:bg-primary-soft data-highlighted-start:before:left-1/2 data-highlighted-end:before:right-1/2',
        'data-outside-view:before:hidden',
    ],
])
const dotClass = computed(() => [
    'relative z-1 flex items-center justify-center rounded-full transition-colors duration-150',
    narrow ? 'size-[38px]' : 'size-7 touch:size-9',
    'group-hover/day:bg-fill-hover group-data-disabled/day:bg-transparent',
    // 触屏按下变淡（选中的圆也适用，不改底色）
    'touch:group-active/day:opacity-60 group-data-disabled/day:opacity-100!',
    'group-data-today/day:font-semibold group-data-today/day:text-primary-text group-data-today/day:ring-1 group-data-today/day:ring-primary-border group-data-today/day:ring-inset',
    'group-focus-visible/day:ring-2 group-focus-visible/day:ring-focus-ring-soft',
    range
        ? 'group-data-selection-start/day:bg-primary group-data-selection-start/day:text-on-accent group-data-selection-start/day:ring-0 group-data-selection-end/day:bg-primary group-data-selection-end/day:text-on-accent group-data-selection-end/day:ring-0 group-data-highlighted-start/day:bg-primary group-data-highlighted-start/day:text-on-accent group-data-highlighted-start/day:ring-0 group-data-highlighted-end/day:bg-primary group-data-highlighted-end/day:text-on-accent group-data-highlighted-end/day:ring-0'
        : 'group-data-selected/day:bg-primary group-data-selected/day:text-on-accent group-data-selected/day:ring-0',
    'group-data-outside-view/day:bg-transparent! group-data-outside-view/day:text-inherit! group-data-outside-view/day:ring-0!',
])
const CELL = 'flex h-11 cursor-pointer items-center justify-center text-[13px] [&>span]:rounded-[14px] [&>span]:px-3 [&>span]:py-1 [&>span]:transition-colors [&>span]:duration-150 hover:[&>span]:bg-fill-hover touch:active:[&>span]:bg-fill'
</script>

<template>
    <component
        :is="parts.Root"
        v-slot="{grid, weekDays}"
        v-model:placeholder="placeholder"
        :model-value="rekaValue"
        :locale="LOCALE"
        :week-starts-on="0"
        weekday-format="narrow"
        fixed-weeks
        prevent-deselect
        :number-of-months="double ? 2 : 1"
        :is-date-disabled="isDateDisabled"
        class="flex gap-4"
        :class="narrow ? 'px-4 pb-2' : 'px-3 pt-2 pb-2.5'"
        @update:model-value="onRekaUpdate"
    >
        <template v-if="mode === 'date'">
            <div v-for="(month, index) in grid" :key="month.value.toString()" class="flex-1" :class="!narrow && 'w-56 touch:w-70'">
                <div class="mb-1 flex h-9 items-center">
                    <template v-if="index === 0">
                        <button type="button" :class="NAV" :aria-label="$L('上一年')" @click="shift(-12)"><DooIcon :icon="ChevronsLeft" /></button>
                        <component :is="parts.Prev" :class="NAV" :aria-label="$L('上个月')"><DooIcon :icon="ChevronLeft" /></component>
                    </template>
                    <button type="button" :class="TITLE" class="mx-0.5" @click="mode = 'month'">{{ monthTitle(month.value) }}</button>
                    <template v-if="index === grid.length - 1">
                        <component :is="parts.Next" :class="NAV" :aria-label="$L('下个月')"><DooIcon :icon="ChevronRight" /></component>
                        <button type="button" :class="NAV" :aria-label="$L('下一年')" @click="shift(12)"><DooIcon :icon="ChevronsRight" /></button>
                    </template>
                </div>
                <component :is="parts.Grid" class="w-full border-collapse select-none">
                    <component :is="parts.Head">
                        <component :is="parts.Row" class="grid grid-cols-7">
                            <component :is="parts.HeadCell" v-for="day in weekDays" :key="day" class="text-[12px] leading-7 font-normal text-text-3">{{ day }}</component>
                        </component>
                    </component>
                    <component :is="parts.Body">
                        <component :is="parts.Row" v-for="(week, weekIndex) in month.rows" :key="weekIndex" class="grid grid-cols-7">
                            <component :is="parts.Cell" v-for="day in week" :key="day.toString()" :date="day" class="p-0">
                                <component :is="parts.Trigger" :day="day" :month="month.value" :class="dayClass">
                                    <span :class="dotClass">{{ day.day }}</span>
                                </component>
                            </component>
                        </component>
                    </component>
                </component>
            </div>
        </template>
        <div v-else class="flex-1" :class="!narrow && 'w-56 touch:w-70'">
            <div class="mb-1 flex h-9 items-center">
                <button type="button" :class="NAV" @click="shift(mode === 'year' ? -144 : -12)"><DooIcon :icon="ChevronsLeft" /></button>
                <button v-if="mode === 'month'" type="button" :class="TITLE" class="mx-0.5" @click="mode = 'year'">{{ yearTitle(placeholder) }}</button>
                <span v-else class="mx-0.5 flex h-7 flex-1 items-center justify-center font-medium">{{ decadeStart }} - {{ decadeStart + 11 }}</span>
                <button type="button" :class="NAV" @click="shift(mode === 'year' ? 144 : 12)"><DooIcon :icon="ChevronsRight" /></button>
            </div>
            <div class="grid grid-cols-3 gap-x-1 gap-y-2 pt-2">
                <button
                    v-for="cell in mode === 'month' ? monthCells : yearCells"
                    :key="cell.key"
                    type="button"
                    :class="CELL"
                    @click="cell.pick"
                >
                    <span :class="cell.current ? 'bg-primary! text-on-accent' : cell.today && 'font-semibold text-primary-text'">{{ cell.text }}</span>
                </button>
            </div>
        </div>
    </component>
</template>
