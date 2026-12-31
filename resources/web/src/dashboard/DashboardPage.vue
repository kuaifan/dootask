<script setup lang="ts">
/**
 * 仪表盘（/manage/dashboard）
 * - 个人视角：列表 / 四象限；部门负责人可切到部门总览（部门范围用负责人视角弹窗的只选部门模式）
 * - 截止时间文案每 10 秒按服务器时间刷新一次（只在页面显示且窗口在前台时）
 * - 管理员进入 1.5 秒后查一次授权异常，顶部提示，点击去授权设置
 * - 离开页面时放掉刚勾完成、暂留原位的任务
 */
import {computed, onActivated, onDeactivated, onMounted, ref, useTemplateRef, watch} from 'vue'
import {useIntervalFn} from '@vueuse/core'
import {Funnel, LoaderCircle} from 'lucide-vue-next'
import {get} from '@/api/client'
import {goForward} from '@/app/navigation'
import {usePageTitle} from '@/app/title'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {windowActive} from '@/platform/window-active'
import {useOwnerViewStore} from '@/project/owner-view'
import {runCommand} from '@/shell/commands'
import CompactBar from '@/shell/mobile/CompactBar.vue'
import {serverNow} from '@/system/server-time'
import {useTaskStore} from '@/task/store'
import type {DropdownEntry} from '@/ui/dropdown'
import {useUserStore} from '@/user/store'
import {refreshAiToday} from './ai-today'
import DashboardAiToday from './DashboardAiToday.vue'
import DashboardHeader from './DashboardHeader.vue'
import DashboardList from './DashboardList.vue'
import DashboardQuad from './DashboardQuad.vue'
import DashboardTeam from './DashboardTeam.vue'
import {dashboardPrefs} from './preferences'
import {scopeLabels} from './team-rules'
import {useDashboardTeamStore} from './team-store'
import TeamSummary from './TeamSummary.vue'

const NOW_INTERVAL = 10_000
const LICENSE_DELAY = 1500

usePageTitle(() => $L('仪表盘'))

const taskStore = useTaskStore()
const userStore = useUserStore()
const ownerView = useOwnerViewStore()
const team = useDashboardTeamStore()

const header = useTemplateRef<InstanceType<typeof DashboardHeader>>('header')
const active = ref(true)
const now = ref(serverNow())
const warning = ref('')

const view = computed(() => ownerView.available && dashboardPrefs.view === 'team' ? 'team' : 'my')
const running = computed(() => active.value && windowActive.value)

const scope = computed(() => scopeLabels(ownerView.departments.map(item => ({id: Number(item.id), name: item.name ?? ''})), ownerView.ids))
const memberCount = computed(() => team.stats.member_count)
const scopeMenu = computed<DropdownEntry[]>(() => [{
    label: scope.value.menuLabel,
    icon: Funnel,
    hint: memberCount.value ? $L('(*) 人', memberCount.value) : '',
    command: 'scope',
    divided: true,
}])

function openScope() {
    runCommand('project.ownerView', {scopeOnly: true})
}

const clock = useIntervalFn(() => now.value = serverNow(), NOW_INTERVAL, {immediate: false})

let licenseTimer: ReturnType<typeof setTimeout> | undefined

function loadLicense() {
    clearTimeout(licenseTimer)
    if (!running.value || !userStore.isAdmin) {
        return
    }
    licenseTimer = setTimeout(async () => {
        try {
            const {data} = await get<{error: string[]}>('system/license', {type: 'error'})
            warning.value = data.error?.[0] ?? ''
        } catch {
            warning.value = ''
        }
    }, LICENSE_DELAY)
}

watch(running, value => {
    if (value) {
        now.value = serverNow()
        clock.resume()
    } else {
        clock.pause()
    }
    loadLicense()
}, {immediate: true})

onMounted(() => void refreshAiToday())
watch(() => now.value.format('YYYY-MM-DD HH'), () => void refreshAiToday(true))

onActivated(() => {
    const reactivated = !active.value
    active.value = true
    if (reactivated) {
        void refreshAiToday(true)
    }
})
onDeactivated(() => {
    active.value = false
    taskStore.releaseCompleted()
})
</script>

<template>
    <div class="absolute inset-0 overflow-auto @container/dashboard" :class="windowState.portrait ? 'bg-mobile-page [--mobile-header-bg:var(--color-mobile-page)]' : 'bg-canvas'">
        <CompactBar v-if="windowState.portrait" :title="$L('仪表盘')" :target="() => header?.hello" />
        <!-- 顶上一条拖动窗口（高度同侧栏顶部） -->
        <div v-else class="titlebar-drag absolute inset-x-0 top-0 h-[47px]" />
        <div v-if="warning" class="sticky top-0 z-2 flex justify-center">
            <DooAlert class="titlebar-no-drag cursor-pointer rounded-t-none border-t-0" type="warning" show-icon @click="goForward({name: 'manage-setting-license'})">{{ warning }}</DooAlert>
        </div>
        <div
            class="mx-auto flex w-full max-w-[1396px] flex-col"
            :class="windowState.portrait
                ? 'gap-4 px-4 pt-[calc(var(--safe-top)+12px)] pb-6'
                : 'gap-10 p-14 @max-[1200px]/dashboard:gap-7 @max-[1200px]/dashboard:p-8 @max-[600px]/dashboard:gap-5 @max-[600px]/dashboard:px-3 @max-[600px]/dashboard:py-5'"
        >
            <!-- 「AI 今日」自带顶部间距随 0fr ↔ 1fr 过渡，避免隐藏时在 flex-col 中产生双倍 gap -->
            <div class="flex flex-col">
                <DashboardHeader ref="header" :now="now" :extra-menu="scopeMenu" @scope="openScope">
                    <template #teamSub><TeamSummary /></template>
                    <template #teamSeg>
                        <em class="truncate font-medium not-italic">{{ scope.label }}</em>
                        <em
                            v-if="memberCount"
                            class="inline-flex h-[19px] min-w-[19px] shrink-0 items-center justify-center rounded-[10px] bg-dashboard-fill px-[5px] text-[11px] font-medium text-text-2 not-italic tabular-nums"
                            :title="$L('团队成员 (*) 人', memberCount)"
                        >{{ memberCount }}</em>
                        <DooIcon v-else-if="team.statsLoading" :icon="LoaderCircle" class="shrink-0 animate-spin-slow text-[14px] text-primary" />
                    </template>
                    <template #teamBadge>
                        <em
                            v-if="memberCount"
                            class="absolute -top-[5px] -right-1.5 h-4 min-w-4 rounded-lg bg-primary px-1 text-center text-[10px] leading-4 text-on-accent not-italic tabular-nums"
                        >{{ memberCount > 99 ? '99+' : memberCount }}</em>
                        <span v-else-if="team.statsLoading" class="absolute -top-1 -right-1 flex size-3.5 items-center justify-center rounded-full bg-surface">
                            <DooIcon :icon="LoaderCircle" class="animate-spin-slow text-[12px] text-primary" />
                        </span>
                    </template>
                </DashboardHeader>
                <DashboardAiToday v-if="view !== 'team'" />
            </div>
            <!-- 列表 / 四象限 / 部门总览互相切换时保活（部门总览保留列表缓存和展开状态） -->
            <KeepAlive>
                <DashboardTeam v-if="view === 'team'" :now="now" />
                <DashboardList v-else-if="dashboardPrefs.layout === 'list'" :now="now" />
                <DashboardQuad v-else :now="now" />
            </KeepAlive>
        </div>
    </div>
</template>
