<script setup lang="ts">
/**
 * tui-calendar-hi 的 Vue 3 封装：挂载时建实例，属性变化同步到实例，事件原样抛出
 * - events 变化时整批重建（clear + createEvents）
 * - 切换视图、移动、今天、清选区等命令式操作通过 instance() 拿实例调用（调用方要紧接着读新的显示范围）
 */
import Calendar, {type EventObject, type ExternalEventTypes, type Options} from 'tui-calendar-hi'
import 'tui-calendar-hi/toastui-calendar.css'
import {onBeforeUnmount, onMounted, shallowRef, useTemplateRef, watch} from 'vue'
import type {CalendarView} from './rules'
import {calendarTheme} from './theme'
import './calendar.css'

const props = defineProps<{
    /** 初始视图 */
    defaultView: CalendarView
    readOnly: boolean
    week: NonNullable<Options['week']>
    month: NonNullable<Options['month']>
    template: NonNullable<Options['template']>
    events: EventObject[]
}>()

const emit = defineEmits<{
    selectDateTime: Parameters<ExternalEventTypes['selectDateTime']>
    beforeUpdateEvent: Parameters<ExternalEventTypes['beforeUpdateEvent']>
    clickDayName: Parameters<ExternalEventTypes['clickDayName']>
    clickEvent: Parameters<ExternalEventTypes['clickEvent']>
}>()

const container = useTemplateRef<HTMLElement>('container')
const calendar = shallowRef<Calendar>()

onMounted(() => {
    const instance = new Calendar(container.value!, {
        defaultView: props.defaultView,
        isReadOnly: props.readOnly,
        usageStatistics: false,
        useFormPopup: false,
        useDetailPopup: false,
        week: props.week,
        month: props.month,
        template: props.template,
        theme: calendarTheme,
    })
    instance.on('selectDateTime', info => emit('selectDateTime', info))
    instance.on('beforeUpdateEvent', info => emit('beforeUpdateEvent', info))
    instance.on('clickDayName', info => emit('clickDayName', info))
    instance.on('clickEvent', info => emit('clickEvent', info))
    instance.createEvents(props.events)
    calendar.value = instance
})

onBeforeUnmount(() => {
    calendar.value?.off()
    calendar.value?.destroy()
    calendar.value = undefined
})

watch(() => props.readOnly, isReadOnly => calendar.value?.setOptions({isReadOnly}))
watch(() => props.template, template => calendar.value?.setOptions({template}))
watch(() => props.events, events => {
    calendar.value?.clear()
    calendar.value?.createEvents(events)
})

defineExpose({
    instance: () => calendar.value,
})
</script>

<template>
    <div ref="container" class="calendar-host h-full" />
</template>
