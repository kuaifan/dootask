<script setup lang="ts">
/**
 * 汇报编辑独立页 /single/report/edit/:reportEditId：数字为修改，否则新增
 * - 保存成功后地址换成刚保存的那份（改为修改）；Electron 子窗口里广播给主窗口（由主窗口提示）并关闭窗口
 */
import {computed} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {routeId} from '@/app/single'
import {usePageTitle} from '@/app/title'
import {$L} from '@/i18n'
import {electronBroadcast} from '@/platform/electron'
import {env} from '@/platform/env'
import ReportEdit from '../ReportEdit.vue'
import {REPORT_SAVED_CHANNEL} from '../windows'

const route = useRoute()
const router = useRouter()
const reportId = computed(() => routeId(route.params.reportEditId))

usePageTitle(() => $L(reportId.value > 0 ? '修改报告' : '新增报告'))

function saved(payload: {data: unknown, msg: string}) {
    if (env.isSubWindow) {
        electronBroadcast(REPORT_SAVED_CHANNEL, payload)
        window.close()
        return
    }
    const id = (payload.data as {id?: number} | null)?.id
    if (typeof id === 'number' && id !== reportId.value) {
        void router.replace({name: 'single-report-edit', params: {reportEditId: id}})
    }
}
</script>

<template>
    <main class="relative h-dvh bg-surface">
        <ReportEdit :report-id class="absolute! inset-0" @saved="saved" />
    </main>
</template>
