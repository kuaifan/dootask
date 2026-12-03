<script setup lang="ts">
/**
 * 日历：我负责的任务按日 / 周 / 月显示
 * - 显示范围变化时按范围拉任务（上一次没回来时排队，回来后拉最新的范围）；WebSocket 重连后 5 秒刷新当前范围
 * - 拖选时间段（月视图按整天）或点周 / 日视图的日期头新建任务，整天的换成上下班时间，负责人为自己，关闭时清掉选区
 * - 拖动、拉伸事件改时间（变化不到 1 分钟不提交），取消或失败时放回原位置；触屏设备只读
 * - 离开页面清掉刚完成任务的临时保留
 * - 当前范围的文字交给 AI 助手页面上下文（calendarRangeText）
 */
import {computed, onActivated, onDeactivated, ref, useTemplateRef, watch} from 'vue'
import {ChevronLeft, ChevronRight} from 'lucide-vue-next'
import type {EventObject, ExternalEventTypes, Options} from 'tui-calendar-hi'
import {alertApiError} from '@/api/feedback'
import {usePageTitle} from '@/app/title'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {socketState} from '@/realtime/socket'
import {runCommand} from '@/shell/commands'
import NavBar from '@/shell/mobile/NavBar.vue'
import NavBarButton from '@/shell/mobile/NavBarButton.vue'
import {useSystemStore} from '@/system/settings'
import {updateTask} from '@/task/actions'
import {DEFAULT_WORK_TIME, withWorkTime} from '@/task/times'
import {useTaskStore} from '@/task/store'
import type {DisplayTask} from '@/task/rules'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import {useUserStore} from '@/user/store'
import {dayjs} from '@/utils/dayjs'
import {calendarView, setCalendarView} from './preferences'
import {CALENDAR_VIEWS, calendarTasks, dayNames, movedTimes, rangeText, selectionTimes, toEvents, type CalendarView} from './rules'
import TuiCalendar from './TuiCalendar.vue'
import {calendarRangeText} from './viewing'

type Info<K extends keyof ExternalEventTypes> = Parameters<ExternalEventTypes[K]>[0]

usePageTitle(() => $L('日历'))

const store = useTaskStore()
const system = useSystemStore()
const user = useUserStore()
const touch = useTouch()
const calendar = useTemplateRef<InstanceType<typeof TuiCalendar>>('calendar')

const VIEW_LABELS: Record<CalendarView, string> = {
    day: '[calendar_view].日',
    week: '[calendar_view].周',
    month: '[calendar_view].月',
}

const names = dayNames()
const week: NonNullable<Options['week']> = {
    showTimezoneCollapseButton: true,
    timezonesCollapsed: false,
    eventView: true,
    taskView: false,
    dayNames: names,
}
const month: NonNullable<Options['month']> = {startDayOfWeek: 0, dayNames: names}

function eventTitle({title}: EventObject): string {
    return title ?? ''
}

const template = computed<NonNullable<Options['template']>>(() => ({
    allday: eventTitle,
    time: eventTitle,
    ...windowState.width < 600 ? {monthGridHeaderExceed: (count: number) => `<span>+${count}</span>`} : {},
}))

const events = computed(() => toEvents(calendarTasks(store.tasks, store.completeTemps, store.find), store.now))

const range = ref({text: '', time: ''})

function syncRange() {
    const instance = calendar.value?.instance()
    if (!instance) {
        return
    }
    const date = dayjs(instance.getDate().toDate())
    const start = dayjs(instance.getDateRangeStart().toDate())
    const end = dayjs(instance.getDateRangeEnd().toDate())
    range.value = {
        text: rangeText(calendarView.value, date, start, end),
        time: `${start.format('YYYY-MM-DD')},${end.format('YYYY-MM-DD')}`,
    }
    calendarRangeText.value = range.value.text
}

// 按范围拉任务：正在拉时只记下最新的范围，回来后再拉
let loading = false
let pending = ''

async function load(time: string) {
    if (loading) {
        pending = time
        return
    }
    loading = true
    try {
        await store.load({time})
    } catch (error) {
        console.warn('[calendar]', error)
    } finally {
        loading = false
    }
    if (pending) {
        const next = pending
        pending = ''
        void load(next)
    }
}

watch(() => range.value.time, time => time && load(time))

const active = ref(false)
let reconnectTimer: ReturnType<typeof setTimeout> | undefined

watch(() => socketState.openCount, count => {
    if (count <= 1) {
        return
    }
    clearTimeout(reconnectTimer)
    reconnectTimer = setTimeout(() => active.value && range.value.time && load(range.value.time), 5000)
})

onActivated(() => {
    active.value = true
    syncRange()
})

onDeactivated(() => {
    active.value = false
    store.releaseCompleted()
})

function move(offset: number) {
    calendar.value?.instance()?.move(offset)
    syncRange()
}

function today() {
    calendar.value?.instance()?.today()
    syncRange()
}

function setView(view: CalendarView) {
    setCalendarView(view)
    calendar.value?.instance()?.changeView(view)
    syncRange()
}

function addTask(times: string[]) {
    runCommand('task.add', {
        times: withWorkTime(times, system.settings.task_default_time ?? DEFAULT_WORK_TIME),
        owner: [user.userId],
        onClose: () => calendar.value?.instance()?.clearGridSelections(),
    })
}

function onSelect({start, end}: Info<'selectDateTime'>) {
    addTask(selectionTimes(start, end, calendarView.value))
}

function onClickDayName({date}: Info<'clickDayName'>) {
    const day = dayjs(date).format('YYYY-MM-DD')
    addTask([`${day} 00:00`, `${day} 23:59`])
}

function onClickEvent({event}: Info<'clickEvent'>) {
    runCommand('task.open', (event.raw as DisplayTask).id)
}

async function onUpdate({event, changes}: Info<'beforeUpdateEvent'>) {
    const task = store.find(Number(event.id))
    const times = task && movedTimes(task, changes)
    if (!task || !times) {
        return
    }
    const instance = calendar.value?.instance()
    const restore = () => instance?.updateEvent(event.id, event.calendarId, {start: event.start, end: event.end})
    instance?.updateEvent(event.id, event.calendarId, changes)
    try {
        const result = await updateTask({task_id: task.id, times})
        if (result) {
            toast.success(result.msg)
        } else {
            restore()
        }
    } catch (error) {
        restore()
        alertApiError(error)
    }
}
</script>

<template>
    <div class="absolute inset-0 flex flex-col" :class="windowState.portrait ? 'bg-mobile-page [--mobile-header-bg:transparent]' : 'bg-canvas'">
        <!-- 顶上一条拖动窗口（高度同侧栏顶部） -->
        <div v-if="!windowState.portrait" class="titlebar-drag absolute inset-x-0 top-0 h-[47px]" />
        <template v-if="windowState.portrait">
            <NavBar :title="$L('日历')">
                <template #right>
                    <div class="mr-4 flex rounded-[10px] bg-bg p-0.5">
                        <button
                            v-for="view in CALENDAR_VIEWS"
                            :key="view"
                            type="button"
                            class="h-7 min-w-8 rounded-lg px-1.5 text-[13px]"
                            :class="calendarView === view ? 'bg-surface-raised font-semibold text-text shadow-sm' : 'text-text-2'"
                            @click="setView(view)"
                        >
                            {{ $L(VIEW_LABELS[view]) }}
                        </button>
                    </div>
                </template>
            </NavBar>
            <div class="flex shrink-0 items-center gap-2 px-4 pt-1 pb-2.5">
                <div class="min-w-0 flex-1 truncate text-[20px] leading-8 font-semibold text-text">{{ range.text }}</div>
                <NavBarButton :icon="ChevronLeft" :aria-label="$L('上一个')" @click="move(-1)" />
                <NavBarButton :icon="ChevronRight" :aria-label="$L('下一个')" @click="move(1)" />
                <NavBarButton class="w-auto! px-2.5 text-[13px]!" @click="today">{{ $L('今天') }}</NavBarButton>
            </div>
        </template>
        <div v-else class="titlebar-area mx-8 mt-8 mb-4 flex shrink-0 items-center gap-0.5">
            <h1 class="mr-6 truncate text-[28px] font-semibold text-text">{{ range.text }}</h1>
            <DooButtonGroup class="ml-3 shrink-0" size="small">
                <DooButton :icon="ChevronLeft" :aria-label="$L('上一个')" @click="move(-1)" />
                <DooButton :icon="ChevronRight" :aria-label="$L('下一个')" @click="move(1)" />
            </DooButtonGroup>
            <DooButton class="ml-3 shrink-0" size="small" @click="today">{{ $L('今天') }}</DooButton>
            <div class="ml-6 flex flex-1 justify-end">
                <DooButtonGroup>
                    <DooButton v-for="view in CALENDAR_VIEWS" :key="view" :type="calendarView === view ? 'primary' : 'default'" @click="setView(view)">
                        {{ $L(VIEW_LABELS[view]) }}
                    </DooButton>
                </DooButtonGroup>
            </div>
        </div>
        <div class="min-h-0 flex-1 overflow-hidden" :class="!windowState.portrait && 'px-8 pb-1.5'">
            <TuiCalendar
                ref="calendar"
                :default-view="calendarView"
                :read-only="touch"
                :week="week"
                :month="month"
                :template="template"
                :events="events"
                @select-date-time="onSelect"
                @before-update-event="onUpdate"
                @click-day-name="onClickDayName"
                @click-event="onClickEvent"
            />
        </div>
    </div>
</template>
