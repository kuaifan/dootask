<script setup lang="ts">
/**
 * 个人视角 · 列表布局
 * - 统计卡：超期 / 今日到期 / 待完成（右上角弱化显示待开始）/ 我协助的，点击滚到对应分组并闪一下边框（收起的先展开）
 * - 分组：只显示有任务的组，末尾附本周完成；点组头展开 / 收起（当天记忆），未手动操作的按进入页面时的策略快照
 * - 每组先显示 10 条（本周完成 5 条），「还有 N 项」展开全部
 * - 全部清空时显示缺省态：本周有完成列出近期完成，新用户引导创建项目，其余引导新建任务
 */
import {computed, nextTick, onActivated, onMounted, reactive, ref} from 'vue'
import {Check, ChevronDown, CircleCheck, Hand, Plus} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {useProjectStore} from '@/project/store'
import {runCommand} from '@/shell/commands'
import {useTaskStore} from '@/task/store'
import type {Dayjs} from '@/utils/dayjs'
import DashboardIcon from './DashboardIcon.vue'
import DashboardMobileRow from './DashboardMobileRow.vue'
import DashboardTaskRow from './DashboardTaskRow.vue'
import {useDashboardGroups, type DashboardGroup} from './groups'
import {dashboardPrefs, setCollapseOverride} from './preferences'
import {ROW_LAYOUT} from './row-layout'
import {collapseStrategy, completedText, dueTodayCount, groupEmptyText, groupTitle, overdueMaxDays, todayNearest, type GroupType} from './rules'
import {GROUP_TONES} from './tones'

const GROUP_LIMIT = 10
const COMPLETED_LIMIT = 5
const FLASH_DURATION = 1600

const {now} = defineProps<{
    now: Dayjs
}>()

const taskStore = useTaskStore()
const projectStore = useProjectStore()
const {groups, listGroups, assist, week, emptyState} = useDashboardGroups()

const snapshot = ref<GroupType[]>([])
const expanded = reactive(new Set<GroupType>())
const flashType = ref<GroupType | ''>('')
const groupHeads = new Map<GroupType, HTMLElement>()
let flashTimer: ReturnType<typeof setTimeout> | undefined

function takeSnapshot() {
    const {counts} = taskStore.dashboard
    snapshot.value = collapseStrategy(counts)
}

onMounted(takeSnapshot)
onActivated(takeSnapshot)

function collapsed(type: GroupType): boolean {
    const override = dashboardPrefs.overrides[type]
    return override ? override === 'close' : snapshot.value.includes(type)
}

function toggle(type: GroupType) {
    setCollapseOverride(type, collapsed(type) ? 'open' : 'close')
}

function limitOf(type: GroupType): number {
    return type === 'completed' ? COMPLETED_LIMIT : GROUP_LIMIT
}

function visibleList(group: DashboardGroup) {
    return expanded.has(group.type) ? group.list : group.list.slice(0, limitOf(group.type))
}

function scrollTo(type: GroupType) {
    if (!listGroups.value.some(group => group.type === type)) {
        return
    }
    if (collapsed(type)) {
        toggle(type)
    }
    void nextTick(() => {
        const head = groupHeads.get(type)
        if (!head) {
            return
        }
        head.scrollIntoView({behavior: 'smooth', block: 'start'})
        clearTimeout(flashTimer)
        flashType.value = type
        flashTimer = setTimeout(() => flashType.value = '', FLASH_DURATION)
    })
}

function headRef(type: GroupType, el: unknown) {
    if (el instanceof HTMLElement) {
        groupHeads.set(type, el)
    } else {
        groupHeads.delete(type)
    }
}

const cards = computed(() => {
    const {overdue, today, todo, upcoming} = groups.value
    return [
        {
            type: 'overdue' as const,
            count: overdue.count,
            bg: 'bg-dashboard-card-red',
            title: (() => {
                const days = overdueMaxDays(taskStore.dashboard.overdue, now)
                return days > 0 ? $L('最久 (*) 天', days) : ''
            })(),
        },
        {
            type: 'today' as const,
            count: today.count,
            bg: 'bg-dashboard-card-blue',
            title: (() => {
                const nearest = todayNearest(taskStore.dashboard.today)
                return nearest ? `${$L('最近')} ${nearest}` : ''
            })(),
        },
        {type: 'todo' as const, count: todo.count, bg: 'bg-dashboard-card-green', title: '', upcoming: upcoming.count},
        {
            type: 'assist' as const,
            count: assist.value.length,
            bg: 'bg-dashboard-card-grey',
            title: (() => {
                const count = dueTodayCount(assist.value, now)
                return count > 0 ? $L('今天 (*) 项到期', count) : ''
            })(),
        },
    ]
})

const emptyTitle = computed(() => {
    switch (emptyState.value) {
        case 'completed':
            return $L('太棒了，任务全部清空')
        case 'new':
            return $L('欢迎使用 DooTask')
        default:
            return $L('当前没有待处理任务')
    }
})

const emptySummary = computed(() => {
    switch (emptyState.value) {
        case 'completed':
            return $L('本周完成了 (*) 项任务', week.value.length)
        case 'new':
            return $L('项目是任务与协作的起点，创建一个开始')
        default:
            return $L('可以新建一项任务，或等待新的工作安排')
    }
})

/** 首次拉取中且本地没有任务缓存时显示加载 */
const firstLoading = computed(() => taskStore.dashboardLoading && taskStore.tasks.length === 0)
</script>

<template>
    <div class="flex flex-col" :class="windowState.portrait ? 'gap-4' : 'gap-10'">
        <!-- 统计卡 -->
        <ul class="grid grid-cols-4 gap-6 @max-[900px]/dashboard:gap-3 @max-[600px]/dashboard:grid-cols-2" :class="windowState.portrait && 'grid-cols-2! gap-2.5!'">
            <li
                v-for="card in cards"
                :key="card.type"
                class="relative flex min-w-0 flex-col justify-center rounded-xl"
                :class="[card.bg, windowState.portrait ? 'min-h-24 gap-2 px-3.5 py-3' : 'min-h-[124px] gap-3 px-6 py-5', card.count > 0 ? 'cursor-pointer transition-shadow hover:shadow-[inset_0_0_0_2px_color-mix(in_srgb,var(--color-on-accent)_40%,transparent)]' : 'cursor-default']"
                :title="card.title"
                @click="card.count > 0 && scrollTo(card.type)"
            >
                <div class="text-[14px] leading-4 text-on-accent/85">{{ groupTitle(card.type) }}</div>
                <div class="font-bold tabular-nums text-on-accent" :class="windowState.portrait ? 'text-[26px] leading-10' : 'text-[48px] leading-14'">{{ card.count }}</div>
                <div
                    v-if="card.upcoming"
                    class="absolute origin-bottom-right scale-90 cursor-pointer text-right text-on-accent"
                    :class="windowState.portrait ? 'top-3 right-3.5' : 'top-5 right-6'"
                    @click.stop="scrollTo('upcoming')"
                >
                    <div class="text-[20px] leading-5 font-medium tabular-nums">{{ card.upcoming }}</div>
                    <div class="mt-px text-[12px] leading-4 whitespace-nowrap">{{ $L('待开始') }}</div>
                </div>
            </li>
        </ul>
        <!-- 分组 -->
        <div>
            <div v-if="listGroups.length === 0" class="flex flex-col items-center justify-center text-[13px] text-text-3" :class="windowState.portrait ? 'px-3.5 pt-[38px] pb-[30px]' : 'px-[30px] pt-12 pb-[42px]'">
                <div v-if="firstLoading" class="flex min-h-[260px] items-center justify-center"><DooSpin /></div>
                <div v-else class="flex w-full max-w-[720px] flex-col items-center text-center">
                    <span class="flex size-12 items-center justify-center rounded-full text-[23px]" :class="emptyState === 'new' ? 'bg-warning-soft text-warning-text' : 'bg-success-soft text-success-text'">
                        <DooIcon :icon="emptyState === 'new' ? Hand : Check" />
                    </span>
                    <strong class="mt-4 leading-[1.4] font-semibold text-text" :class="windowState.portrait ? 'text-[16px]' : 'text-[18px]'">{{ emptyTitle }}</strong>
                    <span class="mt-2 leading-[1.6]">{{ emptySummary }}</span>
                    <div v-if="emptyState === 'new'" class="mt-[19px]">
                        <DooButton class="min-w-28" type="primary" :icon="Plus" @click="runCommand('project.add')">{{ $L('创建第一个项目') }}</DooButton>
                    </div>
                    <div v-else-if="emptyState === 'idle'" class="mt-[19px]">
                        <DooButton class="min-w-28" :icon="Plus" @click="runCommand('task.add')">{{ $L('新建任务') }}</DooButton>
                    </div>
                    <span v-if="emptyState === 'new'" class="mt-3.5 text-[12px]">{{ $L('已有团队？请同事把你加入项目即可') }}</span>
                    <div v-if="emptyState === 'completed'" class="w-full max-w-[680px] border-t border-separator text-left" :class="windowState.portrait ? 'mt-6' : 'mt-[30px]'">
                        <div class="flex items-center justify-between pt-3.5 pb-2 text-[12px] text-text-2">
                            <span>{{ $L('近期完成') }}</span>
                            <em class="text-[11px] text-text-3 not-italic">{{ $L('本周 (*) 项', week.length) }}</em>
                        </div>
                        <div
                            v-for="task in week.slice(0, COMPLETED_LIMIT)"
                            :key="task.id"
                            class="grid cursor-pointer items-center gap-2.5 border-t border-separator py-2.5 text-text-2 hover:text-text"
                            :class="windowState.portrait ? 'grid-cols-[22px_minmax(0,1fr)_78px]' : 'grid-cols-[22px_minmax(0,1fr)_130px_82px] @max-[900px]/dashboard:grid-cols-[22px_minmax(0,1fr)_100px_78px] @max-[600px]/dashboard:grid-cols-[22px_minmax(0,1fr)_78px]'"
                            @click="runCommand('task.open', task.id)"
                        >
                            <DooIcon :icon="CircleCheck" solid class="text-[18px] text-primary" />
                            <span class="truncate text-[13px]">{{ task.name }}</span>
                            <span class="truncate text-[11.5px] text-text-3" :class="windowState.portrait ? 'hidden' : '@max-[600px]/dashboard:hidden'">{{ projectStore.find(task.project_id)?.name }}</span>
                            <span class="truncate text-right text-[11.5px] text-text-3">{{ completedText(task.complete_at, now) }}</span>
                        </div>
                    </div>
                </div>
            </div>
            <template v-for="group in listGroups" :key="group.type">
                <div
                    :ref="el => headRef(group.type, el)"
                    class="flex min-h-10 cursor-pointer scroll-mt-4 items-center gap-3 transition-shadow duration-350"
                    :class="[windowState.portrait ? 'px-5 py-[13px]' : 'py-2.5 pr-3', flashType === group.type && 'shadow-[inset_0_0_0_2px_var(--color-primary)]']"
                    @click="toggle(group.type)"
                >
                    <i class="h-4 w-[3px] shrink-0" :class="GROUP_TONES[group.type].dot" />
                    <span class="text-[16px]" :class="[GROUP_TONES[group.type].title, windowState.portrait ? 'font-normal' : 'font-semibold']">{{ groupTitle(group.type) }}（{{ group.count }}）</span>
                    <DooIcon :icon="ChevronDown" class="ml-auto text-[18px] transition-transform duration-300" :class="[GROUP_TONES[group.type].chevron, collapsed(group.type) && '-rotate-90']" />
                </div>
                <template v-if="!collapsed(group.type)">
                    <div v-if="group.list.length === 0" class="flex items-center justify-center gap-2 px-5 py-[22px] text-[12.5px] text-text-3">
                        <span class="flex size-[22px] items-center justify-center rounded-full bg-success-soft text-[13px] text-success-text"><DooIcon :icon="Check" /></span>
                        <span>{{ groupEmptyText(group.type) }}</span>
                    </div>
                    <div v-else-if="windowState.portrait" class="-mx-4 mb-2 flex flex-col">
                        <DashboardMobileRow
                            v-for="task in visibleList(group)"
                            :key="task.id"
                            :task="task"
                            :now="now"
                            :assist="group.type === 'assist'"
                        />
                    </div>
                    <div v-else class="mb-4 flex flex-col gap-2">
                        <div class="grid min-h-[46px] items-center rounded-lg bg-dashboard-fill text-[14px] text-text-3 *:flex *:items-center *:gap-1" :class="ROW_LAYOUT.grid">
                            <span />
                            <span><DashboardIcon name="task" />{{ $L('任务') }}</span>
                            <span :class="ROW_LAYOUT.mid"><DashboardIcon name="subtask" />{{ $L('子任务') }}</span>
                            <span :class="ROW_LAYOUT.midText"><DashboardIcon name="project" />{{ $L('项目') }}</span>
                            <span :class="ROW_LAYOUT.narrow"><DashboardIcon name="priority" />{{ $L('优先级') }}</span>
                            <span><DashboardIcon name="calendar" />{{ $L('截止时间') }}</span>
                            <span :class="ROW_LAYOUT.narrow"><DashboardIcon name="status" />{{ $L('状态') }}</span>
                        </div>
                        <DashboardTaskRow
                            v-for="task in visibleList(group)"
                            :key="task.id"
                            :task="task"
                            :now="now"
                            :assist="group.type === 'assist'"
                        />
                    </div>
                    <div
                        v-if="group.list.length > limitOf(group.type) && !expanded.has(group.type)"
                        class="cursor-pointer text-[12.5px] text-text-3 transition-colors hover:text-success-text"
                        :class="windowState.portrait ? '-mx-4 -mt-2 mb-2 py-3 pl-14' : '-mt-2 mb-4 px-5 py-2.5'"
                        @click="expanded.add(group.type)"
                    >
                        {{ $L('还有 (*) 项', group.list.length - limitOf(group.type)) }} →
                    </div>
                </template>
            </template>
        </div>
    </div>
</template>
