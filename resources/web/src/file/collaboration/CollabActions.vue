<script setup lang="ts">
/**
 * 协作文件的操作按钮：打开来源、下载（Electron 显示本地状态，见 local-files.ts）
 * - compact：宫格卡片里的无底色小按钮
 */
import {computed} from 'vue'
import {Download, FolderOpen, LoaderCircle, SquareArrowOutUpRight} from 'lucide-vue-next'
import {$L} from '@/i18n'
import type {LocalStatus} from './local-files'

const {status, compact = false} = defineProps<{
    status: LocalStatus
    compact?: boolean
}>()

const emit = defineEmits<{
    locate: []
    download: []
}>()

const downloadLabel = computed(() => status === 'available' ? $L('在文件夹中显示') : $L('下载'))
const buttonClass = computed(() => [
    'flex cursor-pointer items-center justify-center text-text-2 hover:text-primary disabled:cursor-default',
    compact ? 'size-7' : 'size-[30px] rounded-[5px] hover:bg-primary/8',
])
</script>

<template>
    <div class="flex text-[18px]" @click.stop>
        <button v-tooltip="$L('打开来源')" type="button" :class="buttonClass" :aria-label="$L('打开来源')" @click="emit('locate')">
            <DooIcon :icon="SquareArrowOutUpRight" />
        </button>
        <button
            v-tooltip="downloadLabel"
            type="button"
            :class="buttonClass"
            :aria-label="downloadLabel"
            :disabled="status === 'downloading'"
            @click="emit('download')"
        >
            <DooIcon v-if="status === 'downloading'" :icon="LoaderCircle" class="animate-spin-slow text-[16px]" />
            <DooIcon v-else :icon="status === 'available' ? FolderOpen : Download" />
        </button>
    </div>
</template>
