<script setup lang="ts">
/**
 * 签到月历（「查看更多签到数据」弹窗里）
 * - 头部「YYYY年M月」，上个月 / 下个月（不能翻到未来），不在本月时显示「返回本月」
 * - 今天标「今天」并高亮；已签到标「已签到」，悬停显示各时段；今天没签到标「尚未签到」；非本月的变灰
 * - 翻月时拉记录（超过 600ms 才显示加载遮罩），只采用当前月份的结果，记录按日期累积；拿到本月数据时 emit current
 */
import {computed, onBeforeUnmount, reactive, ref, shallowRef} from 'vue'
import {ChevronLeft, ChevronRight} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {dayNames} from '@/calendar/rules'
import {$L} from '@/i18n'
import {serverNow} from '@/system/server-time'
import {loadCheckinList} from './checkin-list'
import {calendarCells, sectionLines, type CalendarCell, type CheckinDay} from './rules'

const emit = defineEmits<{
    /** 本月的签到记录 */
    current: [list: CheckinDay[]]
}>()

const LOADING_DELAY = 600

const today = serverNow()
const month = shallowRef(today.startOf('month'))
const records = reactive(new Map<string, CheckinDay>())
const spinning = ref(false)

const names = dayNames()
const weeks = computed(() => calendarCells(month.value, today))
const isCurrent = computed(() => month.value.isSame(today, 'month'))

let timer: ReturnType<typeof setTimeout> | undefined
let requestKey = 0

async function load() {
    const key = ++requestKey
    const ym = month.value.format('YYYY-MM')
    clearTimeout(timer)
    timer = setTimeout(() => (spinning.value = true), LOADING_DELAY)
    try {
        const list = await loadCheckinList(ym)
        if (key !== requestKey) {
            return
        }
        list.forEach(item => records.set(item.date, item))
        if (isCurrent.value) {
            emit('current', list)
        }
    } catch (error) {
        if (key === requestKey) {
            alertApiError(error)
        }
    } finally {
        if (key === requestKey) {
            clearTimeout(timer)
            spinning.value = false
        }
    }
}

/** 已签到优先于今天的高亮（与旧版一致） */
function cellClass(cell: CalendarCell): string {
    if (!cell.inMonth) {
        return 'text-text-4'
    }
    if (records.has(cell.date)) {
        return 'bg-fill text-success-text'
    }
    return cell.today ? 'bg-warning text-on-accent' : ''
}

function move(offset: number) {
    month.value = offset === 0 ? today.startOf('month') : month.value.add(offset, 'month')
    void load()
}

void load()

onBeforeUnmount(() => clearTimeout(timer))
</script>

<template>
    <div class="relative overflow-hidden text-text-2">
        <div class="flex items-center border-b border-separator">
            <div class="flex h-10 min-w-0 flex-1 items-center justify-center gap-2 px-2.5">
                <button type="button" class="flex size-7.5 items-center justify-center text-text-3 hover:text-text" :aria-label="$L('上个月')" @click="move(-1)">
                    <DooIcon :icon="ChevronLeft" class="text-[18px]" />
                </button>
                <h4 class="min-w-0 flex-1 truncate text-center font-medium text-text">{{ $L('(*)年(*)月', month.year(), month.month() + 1) }}</h4>
                <button
                    type="button"
                    class="flex size-7.5 items-center justify-center text-text-3 hover:text-text"
                    :class="isCurrent && 'invisible'"
                    :aria-label="$L('下个月')"
                    @click="move(1)"
                >
                    <DooIcon :icon="ChevronRight" class="text-[18px]" />
                </button>
            </div>
            <DooButton v-if="!isCurrent" class="mr-3.5" size="small" @click="move(0)">{{ $L('返回本月') }}</DooButton>
        </div>
        <table class="w-full table-fixed border-collapse">
            <thead>
                <tr>
                    <th v-for="name in names" :key="name" class="h-12 text-center font-bold">{{ name }}</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="(week, row) in weeks" :key="row">
                    <td
                        v-for="cell in week"
                        :key="cell.date"
                        class="h-13 border-t border-r border-separator text-center last:border-r-0"
                        :class="cellClass(cell)"
                    >
                        <div
                            v-tooltip="{content: sectionLines(records.get(cell.date)).join('\n'), disabled: !cell.inMonth || !records.has(cell.date)}"
                            class="flex flex-col items-center justify-center leading-5 *:max-w-full *:truncate *:px-1"
                        >
                            <div>{{ cell.today && cell.inMonth ? $L('今天') : cell.day }}</div>
                            <div v-if="records.has(cell.date)" class="text-xs">{{ $L('已签到') }}</div>
                            <div v-else-if="cell.today && cell.inMonth" class="text-xs">{{ $L('尚未签到') }}</div>
                        </div>
                    </td>
                </tr>
            </tbody>
        </table>
        <div v-if="spinning" class="absolute inset-0 z-1 flex items-center justify-center bg-fill">
            <DooSpin />
        </div>
    </div>
</template>
