/**
 * 日历上次的视图（IndexedDB cacheCalendarView，键名沿用旧版；清缓存时保留），默认月视图
 */
import {ref} from 'vue'
import {onCacheRead} from '@/app/cache'
import {idbGet, idbSet} from '@/storage/idb'
import {CALENDAR_VIEWS, type CalendarView} from './rules'

declare module '@/storage/idb' {
    interface IdbSchema {
        cacheCalendarView: CalendarView
    }
}

export const calendarView = ref<CalendarView>('month')

export function setCalendarView(view: CalendarView): void {
    calendarView.value = view
    void idbSet('cacheCalendarView', view)
}

onCacheRead(async () => {
    const view = await idbGet('cacheCalendarView')
    calendarView.value = CALENDAR_VIEWS.find(item => item === view) ?? 'month'
})
