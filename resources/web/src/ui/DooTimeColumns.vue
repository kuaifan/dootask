<script setup lang="ts">
/**
 * 时、分两列滚动选择（DooDatePicker、DooTimePicker 共用）：v-model 为 'HH:mm'（可为空）
 * 显示时与值变化后把选中项滚到列顶部
 */
import {computed, nextTick, onMounted, useTemplateRef, watch} from 'vue'
import {pad, parseTime} from './date'
import {$L} from '@/i18n'

const {narrow = false} = defineProps<{
    /** 放在底部面板里：列撑满、行更高 */
    narrow?: boolean
}>()

const model = defineModel<string>({default: ''})

const HOURS = Array.from({length: 24}, (_, i) => pad(i))
const MINUTES = Array.from({length: 60}, (_, i) => pad(i))

const columnEls = useTemplateRef<HTMLElement[]>('column')

const time = computed(() => parseTime(model.value))
const columns = computed(() => {
    const [hour = '', minute = ''] = time.value ? time.value.split(':') : []
    return [
        {name: 'hour', label: $L('小时'), items: HOURS, current: hour},
        {name: 'minute', label: $L('分钟'), items: MINUTES, current: minute},
    ]
})

function pick(name: string, item: string) {
    const [hour, minute] = time.value ? time.value.split(':') : ['00', '00']
    model.value = name === 'hour' ? `${item}:${minute}` : `${hour}:${item}`
}

/** 选中项滚到列顶部（面板从隐藏变为显示后也要调一次） */
function scroll(smooth: boolean) {
    for (const column of columnEls.value ?? []) {
        const item = column.querySelector<HTMLElement>('[aria-selected=true]')
        column.scrollTo({top: item ? item.offsetTop : 0, behavior: smooth ? 'smooth' : 'auto'})
    }
}

watch(time, () => nextTick(() => scroll(true)))
onMounted(() => scroll(false))

defineExpose({scroll})
</script>

<template>
    <div class="flex gap-1" :class="narrow && 'w-full'">
        <div
            v-for="column in columns"
            ref="column"
            :key="column.name"
            role="listbox"
            :aria-label="column.label"
            class="relative flex flex-col overflow-y-auto overscroll-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            :class="narrow ? 'h-60 flex-1 pb-50' : 'h-56 w-14 pb-48 touch:h-60 touch:pb-50'"
        >
            <button
                v-for="item in column.items"
                :key="item"
                type="button"
                role="option"
                :aria-selected="item === column.current"
                class="shrink-0 cursor-pointer rounded-[6px] tabular-nums transition-colors duration-150"
                :class="[
                    narrow ? 'h-10 text-[16px]' : 'h-8 text-[14px] touch:h-10 touch:text-[16px]',
                    item === column.current ? 'bg-primary-soft font-semibold text-primary-text' : 'text-text hover:bg-fill-hover touch:active:bg-fill',
                ]"
                @click="pick(column.name, item)"
            >
                {{ item }}
            </button>
        </div>
    </div>
</template>
