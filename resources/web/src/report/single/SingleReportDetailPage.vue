<script setup lang="ts">
/**
 * 汇报详情独立页 /single/report/detail/:reportDetailId：数字为查看（标记已读），否则为分享码
 */
import {computed} from 'vue'
import {useRoute} from 'vue-router'
import {routeId} from '@/app/single'
import {usePageTitle} from '@/app/title'
import {$L} from '@/i18n'
import ReportDetail from '../ReportDetail.vue'

const route = useRoute()
const target = computed(() => {
    const value = route.params.reportDetailId
    return routeId(value) || (typeof value === 'string' ? value : '')
})

usePageTitle(() => $L('报告详情'))
</script>

<template>
    <main class="h-dvh overflow-y-auto bg-surface">
        <ReportDetail v-if="target" :key="target" :target />
    </main>
</template>
