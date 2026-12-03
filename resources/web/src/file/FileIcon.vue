<script setup lang="ts">
/**
 * 文件类型图标：按文件类型取 images/file/{主题}/{类型}.svg，未知类型显示通用图标；共享的文件夹换成共享文件夹图标
 */
import {computed} from 'vue'
import {originUrl} from '@/platform/url'
import {themeName} from '@/system/theme'

const TYPES = new Set([
    'archive', 'cad', 'code', 'document', 'drawio', 'excel', 'flow', 'folder', 'media', 'mind', 'ofd', 'pdf',
    'picture', 'ppt', 'sheet', 'tif', 'txt', 'updir', 'upload', 'word', 'wps',
])

const {type, share = false} = defineProps<{
    type: string
    share?: boolean
}>()

const src = computed(() => {
    const name = type === 'folder' && share ? 'folder-share' : TYPES.has(type) ? type : 'other'
    return originUrl(`images/file/${themeName.value}/${name}.svg`)
})
</script>

<template>
    <img :src="src" alt="" class="shrink-0 object-contain" draggable="false">
</template>
