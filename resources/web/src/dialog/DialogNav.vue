<script setup lang="ts">
/**
 * 会话分类导航：左侧菜单图标下拉列出全部分类（带未读数），右侧横向导航按最近使用排序（存 IDB dialogMenuHistorys）
 * - 排序在进入 / 切回消息页时按使用时间排，点分类只记时间，不当场挪位置
 * - 点当前分类发 reselect（滚到下一个要处理的会话）
 * - 当前分类变化时横向导航滚到它
 */
import {computed, nextTick, onActivated, onMounted, ref, useTemplateRef, watch} from 'vue'
import {TextAlignStart} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {idbGet, idbSet} from '@/storage/idb'
import type {DropdownOption} from '@/ui/dropdown'
import {scrollIntoViewX} from '@/utils/scroll'
import {categoryUnread, DIALOG_CATEGORIES, type DialogCategory} from './list'
import type {Dialog} from './types'

declare module '@/storage/idb' {
    interface IdbSchema {
        /** 分类最近使用时间（秒），按时间倒序 */
        dialogMenuHistorys: {type: string, time: number}[]
    }
}

const {dialogs} = defineProps<{
    /** 算未读数用的会话 */
    dialogs: readonly Dialog[]
}>()

const emit = defineEmits<{
    reselect: []
}>()

const active = defineModel<DialogCategory>({required: true})

const list = useTemplateRef<HTMLElement>('list')
const times = ref<Partial<Record<DialogCategory, number>>>({})

const NAMES = Object.fromEntries(DIALOG_CATEGORIES.map(({type, name}) => [type, name])) as Record<DialogCategory, string>

const byRecent = (stamps: Partial<Record<DialogCategory, number>>) => DIALOG_CATEGORIES.map(({type}) => type)
    .sort((a, b) => (stamps[b] ?? 0) - (stamps[a] ?? 0))
/** 横向导航的显示顺序，挂载和切回页面时排 */
const ordered = ref<DialogCategory[]>(DIALOG_CATEGORIES.map(({type}) => type))

const menu = computed<DropdownOption[]>(() => DIALOG_CATEGORIES.map(({type, name}) => ({
    label: $L(name),
    command: type,
    checked: active.value === type,
})))

const unread = (type: DialogCategory) => categoryUnread(dialogs, type)

function select(type: DialogCategory) {
    if (active.value === type) {
        emit('reselect')
    } else {
        active.value = type
    }
}

function scrollToActive() {
    void nextTick(() => {
        const item = list.value?.querySelector('[data-active]')
        if (list.value && item) {
            scrollIntoViewX(list.value, item)
        }
    })
}

/** 选中的分类记为最近使用，「全部」始终排第一 */
watch(active, type => {
    const now = Math.floor(Date.now() / 1000)
    times.value = {...times.value, [type]: now, '': now + 1}
    const history = byRecent(times.value).map(item => ({type: item, time: times.value[item] ?? 0}))
    idbSet('dialogMenuHistorys', history).catch(error => console.warn('[dialog]', error))
    scrollToActive()
})

onMounted(async () => {
    const history = await idbGet('dialogMenuHistorys') ?? []
    times.value = Object.fromEntries(history.filter(({type}) => type in NAMES).map(({type, time}) => [type, time]))
    ordered.value = byRecent(times.value)
    scrollToActive()
})

onActivated(() => {
    ordered.value = byRecent(times.value)
    scrollToActive()
})
</script>

<template>
    <div class="flex items-center">
        <DooDropdown :items="menu" @command="type => select(type as DialogCategory)">
            <button type="button" class="flex h-full cursor-pointer items-center justify-center text-[16px] text-text-3" :class="windowState.portrait ? 'w-[46px]' : 'w-7'" :aria-label="$L('分类')">
                <DooIcon :icon="TextAlignStart" />
            </button>
            <template #item="{item}">
                <span class="flex-1 truncate">{{ item.label }}</span>
                <DooBadge class="ml-2" size="small" :count="unread(item.command as DialogCategory)" />
            </template>
        </DooDropdown>
        <div ref="list" class="-mt-3 flex flex-1 items-center overflow-x-auto pt-3 [scrollbar-width:none]">
            <div
                v-for="type in ordered"
                :key="type"
                class="flex flex-1 shrink-0 cursor-pointer items-center justify-center px-3 py-0.5 leading-none"
                :class="[active === type ? 'font-medium text-text-2' : 'text-text-3', {'min-w-1/4': windowState.portrait}]"
                :data-active="active === type ? '' : undefined"
                @click="select(type)"
            >
                <div class="relative flex max-w-full items-center justify-center">
                    <em class="truncate not-italic">{{ $L(NAMES[type]) }}</em>
                    <DooBadge class="absolute -top-2.5 -right-1.5" size="small" :count="unread(type)" />
                </div>
            </div>
        </div>
    </div>
</template>
