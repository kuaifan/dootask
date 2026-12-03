<script setup lang="ts">
/**
 * 仪表盘头部
 * - 左：问候语（部门总览时为标题）、日期 + 摘要、服务器时区与本地不同时显示服务器时间
 * - 右：搜索入口；横屏是「列表 / 四象限 / 部门总览」切换（宽度随内容平滑伸缩），竖屏是图标按钮：
 *   能看部门总览的用下拉切换，其余用户点一下在列表和四象限间来回切
 * - 部门总览相关的显示由 team 插槽补充（范围按钮内容、成员数角标、摘要与更新说明），点范围抛出 scope
 */
import {computed, onActivated, onDeactivated, ref, useTemplateRef} from 'vue'
import {useIntervalFn, useResizeObserver} from '@vueuse/core'
import {LayoutGrid, LoaderCircle, Search, TextAlignJustify, Users} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {modKey} from '@/platform/env'
import {useOwnerViewStore} from '@/project/owner-view'
import {runCommand} from '@/shell/commands'
import {useSystemStore} from '@/system/settings'
import {hasTimezoneDifference, serverNow} from '@/system/server-time'
import {useTaskStore} from '@/task/store'
import type {DropdownEntry} from '@/ui/dropdown'
import {useUserStore} from '@/user/store'
import type {Dayjs} from '@/utils/dayjs'
import {dashboardPrefs, setDashboardLayout, setDashboardView, type DashboardLayout} from './preferences'
import {dayText, greeting, mySummary} from './rules'

const {now, extraMenu = []} = defineProps<{
    now: Dayjs
    /** 部门总览时竖屏菜单末尾追加的项（部门范围） */
    extraMenu?: DropdownEntry[]
}>()

const slots = defineSlots<{
    /** 部门总览：副标题后的内容 */
    teamSub?: () => unknown
    /** 部门总览：横屏切换器里选中的那一项（范围选择） */
    teamSeg?: () => unknown
    /** 部门总览：竖屏模式按钮上的角标 */
    teamBadge?: () => unknown
}>()

const emit = defineEmits<{
    /** 点了部门范围（横屏切换器里的部门项、竖屏菜单里的范围项） */
    scope: []
}>()

const taskStore = useTaskStore()
const userStore = useUserStore()
const systemStore = useSystemStore()
const ownerView = useOwnerViewStore()

const teamEnabled = computed(() => ownerView.available)
const view = computed(() => teamEnabled.value && dashboardPrefs.view === 'team' ? 'team' : 'my')

const hello = useTemplateRef<HTMLElement>('hello')
const seg = useTemplateRef<HTMLElement>('seg')
const segInner = useTemplateRef<HTMLElement>('segInner')

const title = computed(() => view.value === 'team'
    ? $L('部门任务总览')
    : greeting(now, userStore.info.nickname ?? '', systemStore.settings['system_welcome'] as string | undefined))

/** 服务器时间精确到秒，只在时区不同（要显示）时走 */
const showServerTime = hasTimezoneDifference()
const serverTime = ref(serverNow())
if (showServerTime) {
    const timer = useIntervalFn(() => serverTime.value = serverNow(), 1000)
    onActivated(timer.resume)
    onDeactivated(timer.pause)
}

const summary = computed(() => mySummary(taskStore.dashboard.counts))

// 外层设显式宽度才能过渡；页面被缓存隐藏时内层宽度为 0，不同步，避免再显示时从 0 展开
useResizeObserver(segInner, () => {
    if (!seg.value || !segInner.value || segInner.value.offsetWidth === 0) {
        return
    }
    const style = getComputedStyle(seg.value)
    seg.value.style.width = `${segInner.value.offsetWidth + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)}px`
})

/** 列表 / 四象限属于个人视角，选中即切回个人视角 */
function setLayout(layout: DashboardLayout) {
    if (dashboardPrefs.view !== 'my') {
        setDashboardView('my')
    }
    setDashboardLayout(layout)
}

const modeIcon = computed(() => view.value === 'team' ? Users : dashboardPrefs.layout === 'quad' ? LayoutGrid : TextAlignJustify)

const modeMenu = computed<DropdownEntry[]>(() => [
    {label: $L('列表'), icon: TextAlignJustify, command: 'list', checked: view.value === 'my' && dashboardPrefs.layout === 'list'},
    {label: $L('四象限'), icon: LayoutGrid, command: 'quad', checked: view.value === 'my' && dashboardPrefs.layout === 'quad'},
    {label: $L('部门总览'), icon: Users, command: 'team', checked: view.value === 'team'},
    ...view.value === 'team' ? extraMenu : [],
])

function onModeMenu(command: string | number | undefined) {
    if (command === 'team') {
        setDashboardView('team')
    } else if (command === 'list' || command === 'quad') {
        setLayout(command)
    } else if (command === 'scope') {
        emit('scope')
    }
}

const segItem = 'flex min-h-8 min-w-0 cursor-pointer items-center rounded-lg px-4 text-center text-[14px] whitespace-nowrap text-text-3'
const segActive = 'bg-dashboard-seg-active text-text'

defineExpose({hello})
</script>

<template>
    <div :class="windowState.portrait ? 'grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-3' : 'titlebar-area flex flex-wrap items-start gap-3.5'">
        <div :class="windowState.portrait ? 'contents' : 'flex min-w-[220px] flex-1 flex-col gap-3'">
            <h2
                ref="hello"
                class="truncate text-text"
                :class="windowState.portrait ? 'col-start-1 row-start-1 min-h-8 text-[24px] leading-8 font-semibold' : 'text-[36px] leading-[42px] font-medium @max-[1200px]/dashboard:text-[28px] @max-[1200px]/dashboard:leading-10'"
            >
                {{ title }}
            </h2>
            <!-- 日期与摘要按文字排版连着折行（flex 会把两段各自折行）；日期本身不拆开 -->
            <div class="col-span-full text-[16px] text-text-2">
                <template v-if="view === 'my'">
                    <span class="whitespace-nowrap">{{ dayText(now) }}</span> · {{ summary }}
                    <Transition
                        enter-active-class="transition-opacity duration-300 delay-1000"
                        enter-from-class="opacity-0"
                        leave-active-class="transition-opacity duration-200"
                        leave-to-class="opacity-0"
                    >
                        <DooIcon v-if="taskStore.dashboardLoading" :icon="LoaderCircle" class="ml-1.5 animate-spin-slow text-[14px] text-primary" />
                    </Transition>
                </template>
                <template v-else>
                    <span class="whitespace-nowrap">{{ dayText(now) }}</span>
                    <slot name="teamSub" />
                </template>
            </div>
            <div v-if="showServerTime" class="col-span-full text-[12px] text-text-3">
                <span class="mr-1">{{ $L('服务器时间') }}:</span>
                <span>{{ serverTime.format('YYYY-MM-DD HH:mm:ss') }}</span>
            </div>
        </div>
        <div class="flex flex-wrap items-center justify-end" :class="windowState.portrait ? 'col-start-2 row-start-1 gap-2' : 'flex-1 gap-3'">
            <div
                v-if="windowState.portrait"
                class="flex size-8 cursor-pointer items-center justify-center rounded-[10px] bg-dashboard-fill text-[18px] text-text-2"
                @click="runCommand('search.open')"
            >
                <DooIcon :icon="Search" />
            </div>
            <div
                v-else
                class="flex h-10 w-[200px] cursor-pointer items-center gap-2 rounded-xl bg-dashboard-fill px-4 text-[14px] text-text-3 transition-colors hover:bg-dashboard-fill-pressed"
                @click="runCommand('search.open')"
            >
                <DooIcon :icon="Search" class="text-[20px]" />
                <span class="whitespace-nowrap">{{ $L('搜索') }} ({{ modKey }}+F)</span>
            </div>
            <div v-show="!windowState.portrait" ref="seg" class="flex min-h-10 max-w-full shrink-0 overflow-hidden rounded-xl bg-dashboard-fill p-1 transition-[width] duration-200 motion-reduce:transition-none">
                <div ref="segInner" class="flex w-max shrink-0">
                    <span :class="[segItem, view === 'my' && dashboardPrefs.layout === 'list' && segActive]" @click="setLayout('list')">{{ $L('列表') }}</span>
                    <span :class="[segItem, view === 'my' && dashboardPrefs.layout === 'quad' && segActive]" @click="setLayout('quad')">{{ $L('四象限') }}</span>
                    <span v-if="teamEnabled && view === 'team' && slots.teamSeg" :class="[segItem, segActive, 'max-w-60 gap-1.5']" :title="$L('选择团队范围')" @click="emit('scope')">
                        <slot name="teamSeg" />
                    </span>
                    <span v-else-if="teamEnabled" :class="segItem" @click="setDashboardView('team')">{{ $L('部门总览') }}</span>
                </div>
            </div>
            <template v-if="windowState.portrait">
                <DooDropdown v-if="teamEnabled" :items="modeMenu" placement="bottom-end" @command="onModeMenu">
                    <div class="relative flex size-8 cursor-pointer items-center justify-center rounded-[10px] bg-dashboard-fill text-[18px] text-text-2">
                        <DooIcon :icon="modeIcon" />
                        <slot v-if="view === 'team'" name="teamBadge" />
                    </div>
                </DooDropdown>
                <div
                    v-else
                    class="flex size-8 cursor-pointer items-center justify-center rounded-[10px] bg-dashboard-fill text-[18px] text-text-2"
                    @click="setLayout(dashboardPrefs.layout === 'list' ? 'quad' : 'list')"
                >
                    <DooIcon :icon="modeIcon" />
                </div>
            </template>
        </div>
    </div>
</template>
