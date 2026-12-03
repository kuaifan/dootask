<script setup lang="ts">
/**
 * Electron 文件卡片上的本地状态按钮：未下载（下载）/ 下载中 / 已下载（在文件夹中显示）
 * - 状态问下载管理器（downloadManager messageFileStatus），下载管理器有变化时重新问
 * - 已下载但文件不在了（显示失败）时退回"未下载"
 */
import {computed, onBeforeUnmount, ref, watch} from 'vue'
import {Download, FolderOpen, LoaderCircle} from 'lucide-vue-next'
import {downloadUrl} from '@/app/open'
import {$L} from '@/i18n'
import {electronInvoke, electronListen} from '@/platform/electron'
import {apiUrl} from '@/platform/url'

const {msgId} = defineProps<{
    msgId: number
}>()

type LocalStatus = 'missing' | 'downloading' | 'available'

/** 发起下载后等下载管理器登记好再问状态 */
const REFRESH_DELAY = 500

const status = ref<LocalStatus>('missing')
const label = computed(() => status.value === 'available' ? $L('在文件夹中显示') : $L('下载'))
let refreshTimer: ReturnType<typeof setTimeout> | undefined

async function refresh() {
    try {
        const result = await electronInvoke<{status?: LocalStatus}>('downloadManager', {action: 'messageFileStatus', msgId})
        status.value = result?.status ?? 'missing'
    } catch {
        status.value = 'missing'
    }
}

async function onClick() {
    if (status.value === 'available') {
        const shown = await electronInvoke<boolean>('downloadManager', {action: 'showMessageFile', msgId}).catch(() => false)
        if (!shown) {
            status.value = 'missing'
        }
        return
    }
    status.value = 'downloading'
    downloadUrl(apiUrl(`dialog/msg/download?msg_id=${msgId}`))
    clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => void refresh(), REFRESH_DELAY)
}

watch(() => msgId, () => void refresh(), {immediate: true})
const stopListen = electronListen('downloadItemsChanged', () => void refresh())

onBeforeUnmount(() => {
    stopListen()
    clearTimeout(refreshTimer)
})
</script>

<template>
    <button
        v-tooltip="label"
        type="button"
        class="flex size-6 cursor-pointer items-center justify-center rounded-[3px] text-[18px] text-text-2 hover:bg-status-end/8 hover:text-status-end disabled:cursor-default"
        :aria-label="label"
        :disabled="status === 'downloading'"
        @click.stop="onClick"
    >
        <DooIcon v-if="status === 'downloading'" :icon="LoaderCircle" class="animate-spin-slow text-[16px]" />
        <DooIcon v-else :icon="status === 'available' ? FolderOpen : Download" />
    </button>
</template>
