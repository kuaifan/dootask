<script setup lang="ts">
/**
 * 列表筛选区的搜索按钮：悬停弹出「刷新」，筛选中弹出「取消筛选」；触屏没有悬停，两个按钮直接并排
 *
 * <DooSearchButton :loading="loading" :filtering="filtering" @search="search" @refresh="load" @cancel-filter="reset" />
 */
import {RefreshCw, Search} from 'lucide-vue-next'
import {$L} from '@/i18n'
import DooButton from './DooButton.vue'
import DooPopover from './DooPopover.vue'
import type {Placement} from './popper'
import {useTouch} from './viewport'

const {loading = false, filtering = false, placement = 'bottom'} = defineProps<{
    loading?: boolean
    filtering?: boolean
    placement?: Placement
}>()

const emit = defineEmits<{
    search: []
    refresh: []
    cancelFilter: []
}>()

const touch = useTouch()
</script>

<template>
    <div v-if="touch" class="flex items-center gap-2">
        <DooButton type="primary" :loading="loading" :icon="Search" @click="emit('search')">{{ $L('搜索') }}</DooButton>
        <DooButton v-if="filtering" type="text" @click="emit('cancelFilter')">{{ $L('取消筛选') }}</DooButton>
        <DooButton v-else type="text" :loading="loading" :icon="RefreshCw" @click="emit('refresh')">{{ $L('刷新') }}</DooButton>
    </div>
    <DooPopover v-else trigger="hover" :placement="placement">
        <DooButton type="primary" :loading="loading" :icon="Search" @click="emit('search')">{{ $L('搜索') }}</DooButton>
        <template #content>
            <div class="flex items-center p-1 *:min-w-20">
                <DooButton v-if="filtering" type="text" @click="emit('cancelFilter')">{{ $L('取消筛选') }}</DooButton>
                <DooButton v-else type="text" :loading="loading" @click="emit('refresh')">{{ $L('刷新') }}</DooButton>
            </div>
        </template>
    </DooPopover>
</template>
