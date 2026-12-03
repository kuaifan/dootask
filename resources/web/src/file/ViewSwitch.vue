<script setup lang="ts">
/**
 * 网格 / 表格视图切换（选中块滑动）；文件列表和协作文件共用
 */
import {LayoutGrid, Menu} from 'lucide-vue-next'
import {$L} from '@/i18n'
import type {FileViewMode} from './preferences'

const mode = defineModel<FileViewMode>({required: true})

const MODES = [
    {value: 'block', icon: LayoutGrid, label: $L('宫格')},
    {value: 'table', icon: Menu, label: $L('列表')},
] as const
</script>

<template>
    <div
        class="relative flex shrink-0 items-center rounded-md bg-surface-raised transition-shadow duration-200 before:absolute before:inset-y-0 before:w-1/2 before:rounded-md before:border before:border-primary before:bg-primary/10 before:transition-[left] before:duration-200 hover:shadow-md"
        :class="mode === 'table' ? 'before:left-1/2' : 'before:left-0'"
    >
        <button
            v-for="item in MODES"
            :key="item.value"
            type="button"
            class="z-1 flex h-[30px] w-8 cursor-pointer items-center justify-center rounded-md text-[17px]"
            :class="mode === item.value ? 'text-primary' : 'text-text-2'"
            :aria-label="item.label"
            @click="mode = item.value"
        >
            <DooIcon :icon="item.icon" />
        </button>
    </div>
</template>
