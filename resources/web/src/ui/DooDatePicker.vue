<script setup lang="ts">
/**
 * 日期选择：v-model 为 Date（传 value-format 时为该格式的字符串）；范围类型为 [开始, 结束]，清空后单个为 ''、范围为 []
 * type：date / datetime / daterange / datetimerange；format 为框里的显示格式（dayjs 写法，如 YYYY/MM/DD HH:mm）
 *
 * <DooDatePicker v-model="day" :placeholder="$L('请选择日期')" />
 * <DooDatePicker v-model="times" type="datetimerange" :shortcuts="shortcuts" @ok="onOk" />
 * <DooDatePicker v-model="time" v-model:open="timeOpen" type="datetimerange"><span>{{ timeText }}</span></DooDatePicker>
 *
 * - 选的过程中值随时更新；date、daterange 选完即收起，带时间的类型或传了 confirm 时底部有「清空 / 确定」，点「确定」发 ok 并收起
 * - 点「清空」或框里的清空图标发 clear；shortcuts 为 [{text, value() → Date 或 [Date, Date]}]，点了直接填值
 * - 默认插槽可替换选择框作触发元素；v-model:open 可由使用方控制开关
 * - 宽屏在下方弹出（范围类型并排两个月），窄屏从底部弹出
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {Calendar} from 'lucide-vue-next'
import DooButton from './DooButton.vue'
import DooCalendar from './DooCalendar.vue'
import DooPickerShell from './DooPickerShell.vue'
import DooTimeColumns from './DooTimeColumns.vue'
import type {ButtonSize} from './button'
import {parseDate, type DateModel, type DateShortcut} from './date'
import type {Placement} from './popper'
import {useNarrow} from './viewport'
import {$L} from '@/i18n'
import type {Dayjs} from '@/utils/dayjs'

type DateType = 'date' | 'datetime' | 'daterange' | 'datetimerange'

const DEFAULT_FORMAT: Record<DateType, string> = {
    date: 'YYYY-MM-DD',
    daterange: 'YYYY-MM-DD',
    datetime: 'YYYY-MM-DD HH:mm',
    datetimerange: 'YYYY-MM-DD HH:mm',
}

const {type = 'date', shortcuts = [], clearable = true, ...props} = defineProps<{
    type?: DateType
    format?: string
    /** 传了则 v-model 为该格式的字符串（dayjs 写法），否则为 Date */
    valueFormat?: string
    placeholder?: string
    shortcuts?: DateShortcut[]
    disabledDate?: (date: Date) => boolean
    placement?: Placement
    clearable?: boolean
    /** 不带时间的类型也要点「确定」才收起 */
    confirm?: boolean
    disabled?: boolean
    size?: ButtonSize
}>()

const model = defineModel<DateModel>()
const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    ok: []
    clear: []
}>()

defineSlots<{
    default?(): unknown
}>()

const narrow = useNarrow()
const calendar = useTemplateRef<InstanceType<typeof DooCalendar>>('calendar')
const timeColumns = useTemplateRef<InstanceType<typeof DooTimeColumns>[]>('timeColumns')
// 面板里正在选的日期；范围只选了开始时只有一项
const draft = ref<Dayjs[]>([])
const timeView = ref(false)

const isRange = computed(() => type.endsWith('range'))
const hasTime = computed(() => type.startsWith('datetime'))
const hasFooter = computed(() => hasTime.value || props.confirm)
const displayFormat = computed(() => props.format || DEFAULT_FORMAT[type])

// 当前值（没有值为 []）
const current = computed<Dayjs[]>(() => {
    if (isRange.value) {
        const list = Array.isArray(model.value) ? model.value.map(value => parseDate(value, props.valueFormat)) : []
        return list.length === 2 && list[0] && list[1] ? list as Dayjs[] : []
    }
    const date = Array.isArray(model.value) ? null : parseDate(model.value, props.valueFormat)
    return date ? [date] : []
})

const text = computed(() => current.value.map(date => date.format(displayFormat.value)).join(' ~ '))
const placeholderText = computed(() => props.placeholder || (hasTime.value ? $L('请选择时间') : $L('请选择日期')))
// 选好日期（范围要两端都选了）才能切到选时间
const timeReady = computed(() => draft.value.length === (isRange.value ? 2 : 1))
const timeBlocks = computed(() => {
    if (!isRange.value) {
        return draft.value.slice(0, 1).map(date => ({title: date.format('YYYY-MM-DD'), time: date.format('HH:mm')}))
    }
    return draft.value.map((date, index) => ({
        title: `${index === 0 ? $L('开始') : $L('结束')} ${date.format('YYYY-MM-DD')}`,
        time: date.format('HH:mm'),
    }))
})

watch(open, value => {
    if (value) {
        draft.value = [...current.value]
        timeView.value = false
        void nextTick(() => calendar.value?.reveal(draft.value[0]))
    }
})

function close() {
    open.value = false
}

function output(dates: Dayjs[]) {
    const toValue = (date: Dayjs) => props.valueFormat ? date.format(props.valueFormat) : date.toDate()
    model.value = isRange.value ? dates.map(toValue) : toValue(dates[0]!)
}

// 日期换成 day，时分沿用 from（没有则用 fallback 'HH:mm'）；不带时间的类型为 0 点
function withTime(day: Dayjs, from: Dayjs | undefined, fallback: string): Dayjs {
    const [hour, minute] = from ? [from.hour(), from.minute()] : fallback.split(':').map(Number) as [number, number]
    return day.hour(hasTime.value ? hour : 0).minute(hasTime.value ? minute : 0).second(0).millisecond(0)
}

// 日历上点了日期（draft 已换成日历里的选择，时分还没带上）
function onPick() {
    if (!isRange.value) {
        draft.value = [withTime(draft.value[0]!, current.value[0], '00:00')]
    } else if (draft.value.length === 2) {
        draft.value = [withTime(draft.value[0]!, current.value[0], '00:00'), withTime(draft.value[1]!, current.value[1], '23:59')]
    } else {
        // 只选了开始：先不改值，等选了结束
        return
    }
    output(draft.value)
    if (!hasFooter.value) {
        close()
    }
}

function pickTime(index: number, time: string) {
    const [hour, minute] = time.split(':').map(Number) as [number, number]
    const list = [...draft.value]
    list[index] = list[index]!.hour(hour).minute(minute).second(0)
    draft.value = list
    output(list)
}

function pickShortcut(item: DateShortcut) {
    const value = item.value()
    const dates = (Array.isArray(value) ? value : [value]).map(date => parseDate(date))
    if (dates.some(date => !date)) {
        return
    }
    draft.value = dates as Dayjs[]
    output(draft.value)
    if (hasFooter.value) {
        timeView.value = false
        calendar.value?.reveal(draft.value[0])
    } else {
        close()
    }
}

function toggleTimeView() {
    timeView.value = !timeView.value
    if (timeView.value) {
        void nextTick(() => timeColumns.value?.forEach(item => item.scroll(false)))
    }
}

function confirmPick() {
    // 范围只选了一天：当作当天开始、当天结束
    if (isRange.value && draft.value.length === 1) {
        const day = draft.value[0]!
        draft.value = [withTime(day, current.value[0], '00:00'), withTime(day, current.value[1], '23:59')]
        output(draft.value)
    }
    emit('ok')
    close()
}

function clear() {
    draft.value = []
    model.value = isRange.value ? [] : ''
    emit('clear')
    close()
}

const SHORTCUT = 'shrink-0 cursor-pointer text-left whitespace-nowrap text-text-2 transition-colors duration-200'
</script>

<template>
    <DooPickerShell
        v-model:open="open"
        :text="text"
        :placeholder="placeholderText"
        :icon="Calendar"
        :clearable="clearable"
        :disabled="disabled"
        :size="size"
        :placement="placement"
        @clear="clear"
    >
        <template v-if="$slots.default" #default>
            <slot />
        </template>
        <template #panel>
            <div class="flex text-[14px] text-text" :class="narrow && 'flex-col'">
                <div
                    v-if="shortcuts.length > 0"
                    class="flex"
                    :class="narrow
                        ? 'gap-2 overflow-x-auto px-4 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden'
                        : 'w-24 flex-col gap-0.5 border-r border-separator px-1.5 py-2'"
                >
                    <button
                        v-for="(item, index) in shortcuts"
                        :key="index"
                        type="button"
                        :class="[SHORTCUT, narrow ? 'rounded-2xl bg-fill px-3.5 py-1.5 text-[14px] active:bg-fill-button-pressed' : 'rounded-[6px] px-2.5 py-1.5 text-[13px] hover:bg-fill-hover hover:text-text touch:py-2.5 touch:text-[15px] touch:active:bg-fill']"
                        @click="pickShortcut(item)"
                    >
                        {{ item.text }}
                    </button>
                </div>
                <div class="flex min-w-0 flex-col" :class="narrow && 'flex-1'">
                    <!-- 日历与选时间叠在同一格：切换时面板高度不变 -->
                    <div class="grid *:col-start-1 *:row-start-1">
                        <DooCalendar
                            ref="calendar"
                            v-model="draft"
                            :class="timeView && 'invisible'"
                            :range="isRange"
                            :double="isRange && !narrow"
                            :narrow="narrow"
                            :disabled-date="disabledDate"
                            @pick="onPick"
                        />
                        <div v-if="hasTime && timeView" class="flex justify-center gap-4 px-3 py-2">
                            <div v-for="(item, index) in timeBlocks" :key="index" class="flex flex-col items-center gap-1.5" :class="narrow && 'max-w-50 flex-1'">
                                <div class="text-[13px] leading-6 text-text-2">{{ item.title }}</div>
                                <DooTimeColumns ref="timeColumns" :model-value="item.time" :narrow="narrow" @update:model-value="pickTime(index, $event)" />
                            </div>
                        </div>
                    </div>
                    <div v-if="hasFooter" class="flex items-center gap-3 border-t border-separator" :class="narrow ? 'px-4 py-2.5' : 'px-3 py-2'">
                        <button
                            v-if="hasTime"
                            type="button"
                            class="text-[13px]"
                            :class="timeReady ? 'cursor-pointer text-primary-text' : 'cursor-not-allowed text-text-4'"
                            :disabled="!timeReady"
                            @click="toggleTimeView"
                        >
                            {{ timeView ? $L('选择日期') : $L('选择时间') }}
                        </button>
                        <div class="ml-auto flex gap-2">
                            <DooButton v-if="clearable" size="small" @click="clear">{{ $L('清空') }}</DooButton>
                            <DooButton type="primary" size="small" @click="confirmPick">{{ $L('确定') }}</DooButton>
                        </div>
                    </div>
                </div>
            </div>
        </template>
    </DooPickerShell>
</template>
