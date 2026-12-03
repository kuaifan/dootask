<script setup lang="ts">
/**
 * 来源导航（宽屏左栏，弹窗变窄时收进列表标题的下拉）：最近、全部成员、部门（彩色点，按层级缩进）、项目
 */
import type {Component} from 'vue'
import type {ViewKey} from './items'

export type NavEntry
    = | {kind: 'title', title: string}
        | {kind: 'nav', key: ViewKey, name: string, icon?: Component, color?: string, level?: number, badge?: number, count?: number}

defineProps<{
    entries: NavEntry[]
    active: ViewKey
}>()

const emit = defineEmits<{
    go: [key: ViewKey]
}>()
</script>

<template>
    <template v-for="(entry, index) in entries" :key="entry.kind === 'nav' ? entry.key : `t${index}`">
        <div v-if="entry.kind === 'title'" class="px-2.5 pt-3.5 pb-1 text-[11px] font-semibold tracking-[0.3px] text-text-3">{{ entry.title }}</div>
        <div
            v-else
            class="flex h-8 cursor-pointer items-center gap-[9px] rounded-lg px-2.5 select-none"
            :class="entry.key === active ? 'bg-surface-raised font-semibold text-text shadow-sm' : 'text-text-2 hover:bg-fill-hover hover:text-text'"
            :style="entry.level ? {paddingLeft: `${10 + entry.level * 12}px`} : undefined"
            @click="emit('go', entry.key)"
        >
            <span v-if="entry.color" class="mx-[5px] size-2 shrink-0 rounded-[3px]" :style="{background: entry.color}" />
            <span v-else-if="entry.icon" class="flex w-[18px] shrink-0 justify-center text-[15px] text-text-3"><DooIcon :icon="entry.icon" /></span>
            <span class="min-w-0 flex-1 truncate text-[13px]">{{ entry.name }}</span>
            <span v-if="entry.badge" class="shrink-0 rounded-full bg-primary-soft px-1.5 text-[11px] leading-[17px] font-semibold text-primary-text tabular-nums">{{ entry.badge }}</span>
            <span v-else-if="entry.count !== undefined" class="text-[11px] text-text-4 tabular-nums">{{ entry.count }}</span>
        </div>
    </template>
</template>
