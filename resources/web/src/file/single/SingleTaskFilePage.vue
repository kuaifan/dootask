<script setup lang="ts">
/**
 * 任务文件独立页 /single/file/task/:fileId：调 project/task/filedetail，按 file_mode 只读显示（见 AttachmentView）
 * - 失败报错，Electron 下确定后关闭窗口
 * - 登记文件名，AI 助手页面标签用
 */
import {computed} from 'vue'
import {useRoute} from 'vue-router'
import {setPageName} from '@/ai/page-names'
import {get} from '@/api/client'
import {routeId, useSingleLoad} from '@/app/single'
import {usePageTitle} from '@/app/title'
import {isElectron} from '@/platform/env'
import AttachmentView from './AttachmentView.vue'
import type {AttachmentDetail} from './single'

interface TaskFileDetail extends AttachmentDetail {
    id: number
    name: string
    ext: string
}

const route = useRoute()
const fileId = computed(() => routeId(route.params.fileId))

const {data: detail, spinning} = useSingleLoad(fileId, async () => {
    const {data} = await get<TaskFileDetail>('project/task/filedetail', {file_id: fileId.value})
    setPageName(`task_file:${data.id}`, data.name)
    return data
}, {closeOnError: isElectron})

usePageTitle(() => detail.value?.name ?? '')

async function loadUpdateAt() {
    const {data} = await get<{id: number, update_at: string}>('project/task/filedetail', {file_id: fileId.value, only_update_at: 'yes'})
    return data
}
</script>

<template>
    <main class="relative h-dvh bg-surface">
        <AttachmentView
            v-if="detail"
            :detail
            :name="detail.name"
            :ext="detail.ext"
            :office-url="`project/task/filedown/?file_id=${detail.id}`"
            :load-update-at
        />
        <div v-if="spinning" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
    </main>
</template>
