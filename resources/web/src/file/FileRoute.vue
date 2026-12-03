<script setup lang="ts">
/**
 * 文件路由（/manage/file/:folderId?/:fileId?）：移动端网页带文件 id 时是单独一层文件页，其余是文件列表
 * - 客户端（Electron / App）打开文件用独立窗口，不走文件页
 */
import {computed} from 'vue'
import {useRoute} from 'vue-router'
import {windowState} from '@/app/window-state'
import {isClient} from '@/platform/env'
import FileViewPage from './content/FileViewPage.vue'
import FilePage from './FilePage.vue'

const route = useRoute()

const fileId = computed(() => {
    const value = String(route.params['fileId'] ?? '')
    return /^\d+$/.test(value) ? Number(value) : 0
})
</script>

<template>
    <FileViewPage v-if="fileId > 0 && windowState.portrait && !isClient" :file-id />
    <FilePage v-else />
</template>
