<script setup lang="ts">
/**
 * 部门总览页头副标题后半：摘要 + 数据更新说明气泡（60 秒复用说明、上次更新时间、立即刷新）
 */
import {computed, ref} from 'vue'
import {Info} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import {dayjs} from '@/utils/dayjs'
import {teamSummary} from './team-rules'
import {TEAM_REUSE_SECONDS, useDashboardTeamStore} from './team-store'

const team = useDashboardTeamStore()
const open = ref(false)

const summary = computed(() => teamSummary(team.stats.blocks))
const updatedAt = computed(() => team.stats.generated_at ? dayjs(team.stats.generated_at).format('HH:mm:ss') : '--')

async function refresh() {
    if (await team.loadAll(true)) {
        open.value = false
        toast.success($L('刷新成功'))
    }
}
</script>

<template>
    <span v-if="summary">&nbsp;· {{ summary }}</span>
    <DooPopover v-model:open="open" placement="bottom-start">
        <DooIcon :icon="Info" class="ml-1.5 cursor-pointer text-[16px] text-text-3 transition-colors hover:text-success-text" />
        <template #content>
            <div class="flex w-[260px] flex-col items-start gap-2 p-3">
                <strong class="text-[13.5px] text-text">{{ $L('数据更新说明') }}</strong>
                <p class="text-[12.5px] leading-[1.65] text-text-3">{{ $L('页面统计数据在 (*) 秒内复用，重点关注任务列表除外。', TEAM_REUSE_SECONDS) }}</p>
                <span class="text-[12px] text-text-3">{{ $L('上次更新：(*)', updatedAt) }}</span>
                <DooButton class="mt-0.5 self-end" type="primary" size="small" :loading="team.statsLoading" @click="refresh">{{ $L('立即刷新') }}</DooButton>
            </div>
        </template>
    </DooPopover>
</template>
