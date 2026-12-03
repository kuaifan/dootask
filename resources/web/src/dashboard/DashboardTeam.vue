<script setup lang="ts">
/**
 * 部门总览：核心指标、成员任务分配、优先级分布、重点关注任务
 * - 数据在 team-store（页头共用）；回到页面时统计超过 60 秒自动强制刷新
 * - 点指标卡、成员、优先级后切换重点关注的条件并平滑滚到该卡片，底部预留一屏高度保证能滚到顶
 * - 部门范围变化时收起成员和优先级的展开
 */
import {computed, nextTick, onActivated, onDeactivated, onMounted, onUnmounted, ref, useTemplateRef, watch} from 'vue'
import {Check} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {isApp} from '@/platform/env'
import {runCommand} from '@/shell/commands'
import {useTouch} from '@/ui/viewport'
import UserAvatar from '@/user/UserAvatar.vue'
import type {Dayjs} from '@/utils/dayjs'
import DashboardIcon from './DashboardIcon.vue'
import {dashboardPrefs} from './preferences'
import PriorityDonut from './PriorityDonut.vue'
import {deadlineText, deadlineTone} from './rules'
import StatusPill from './StatusPill.vue'
import {
    focusEmptyTitle,
    highPriority,
    memberBarWidth,
    percent1,
    priorityItems,
    SOON_DAYS,
    STAGES,
    stageLabel,
    weekDiffText,
    type FocusType,
    type PriorityItem,
    type StageType,
    type TeamMember,
} from './team-rules'
import {TEAM_REUSE_SECONDS, useDashboardTeamStore} from './team-store'
import {DEADLINE_TONES} from './tones'

const MEMBER_LIMIT = 5
const PRIORITY_LIMIT = 6
const PAGE_SIZE = 20

const {now} = defineProps<{
    now: Dayjs
}>()

const team = useDashboardTeamStore()
const touch = useTouch()

const focusCard = useTemplateRef<HTMLElement>('focusCard')
const memberExpand = ref(false)
const priorityExpand = ref(false)
const scrollReserved = ref(false)

const blocks = computed(() => team.stats.blocks)
const members = computed(() => team.stats.members)
const visibleMembers = computed(() => memberExpand.value ? members.value : members.value.slice(0, MEMBER_LIMIT))
const memberMax = computed(() => Math.max(...members.value.map(item => item.total), blocks.value.no_owner ?? 0, 1))
const priorities = computed(() => priorityItems(team.stats.priority, blocks.value.uncompleted ?? 0))
const visiblePriorities = computed(() => priorityExpand.value ? priorities.value : priorities.value.slice(0, PRIORITY_LIMIT))
const list = computed(() => team.currentList)

const STAGE_COLORS: Record<StageType, string> = {
    start: 'bg-dashboard-grey',
    progress: 'bg-dashboard-blue',
    test: 'bg-dashboard-green',
}

const cards = computed(() => [
    {type: 'overdue' as const, label: $L('已超期'), num: blocks.value.overdue ?? 0, bg: 'bg-dashboard-card-red', sub: blocks.value.overdue_owner_count ? $L('涉及 (*) 人', blocks.value.overdue_owner_count) : ''},
    {type: 'uncompleted' as const, label: $L('未完成'), num: blocks.value.uncompleted ?? 0, bg: 'bg-dashboard-card-sand', sub: ''},
    {type: 'soon' as const, label: $L('(*) 天内到期', SOON_DAYS), num: blocks.value.due_soon ?? 0, bg: 'bg-dashboard-card-blue', sub: ''},
    {type: 'completed' as const, label: $L('本周完成'), num: blocks.value.week_completed ?? 0, bg: 'bg-dashboard-card-teal', sub: '', title: weekDiffText(blocks.value)},
])

const chips = computed(() => {
    const high = highPriority(team.stats.priority)
    return [
        {type: 'overdue' as const, label: $L('已超期'), num: blocks.value.overdue ?? 0},
        {type: 'soon' as const, label: $L('(*) 天内到期', SOON_DAYS), num: blocks.value.due_soon ?? 0},
        {type: 'hi' as const, label: high.label, num: high.num},
        {type: 'noowner' as const, label: $L('未分配负责人'), num: blocks.value.no_owner ?? 0},
    ]
})

function scrollToFocus() {
    scrollReserved.value = true
    void nextTick(() => focusCard.value?.scrollIntoView({behavior: 'smooth', block: 'start'}))
}

function onCard(type: 'overdue' | 'uncompleted' | 'soon' | 'completed') {
    if (type === 'completed') {
        return
    }
    if (type === 'uncompleted') {
        team.setFilter({kind: 'type', value: 'uncompleted', label: $L('未完成')})
    } else {
        team.setFocus(type)
    }
    scrollToFocus()
}

function onFocus(type: FocusType) {
    team.setFocus(type)
}

function onNoOwner() {
    team.setFocus('noowner')
    scrollToFocus()
}

function onMember(member: TeamMember) {
    team.setFilter({kind: 'member', value: member.userid, label: `${$L('成员')}: ${member.nickname}`})
    scrollToFocus()
}

function onPriority(item: PriorityItem) {
    team.setFilter({kind: 'level', value: item.level, label: `${$L('优先级')}: ${item.name}`})
    scrollToFocus()
}

function stages(member: TeamMember) {
    return STAGES.filter(type => member.segments[type] > 0).map(type => ({
        type,
        label: stageLabel(type),
        count: member.segments[type],
        percent: percent1(member.segments[type], member.total),
    }))
}

function memberNum(member: TeamMember) {
    const total = $L('(*) 项', member.total)
    return member.overdue > 0 ? `${$L('(*) 超期', member.overdue)} · ${total}` : total
}

watch(() => team.scopeKey, () => {
    memberExpand.value = false
    priorityExpand.value = false
})

onMounted(() => team.alive++)
onUnmounted(() => team.alive--)
onActivated(() => {
    const stale = team.statsLoadedAt > 0 && Date.now() - team.statsLoadedAt >= TEAM_REUSE_SECONDS * 1000
    void team.loadAll(stale)
})
onDeactivated(() => scrollReserved.value = false)

const cardHead = 'flex min-h-[58px] flex-wrap items-center gap-2.5 px-6 py-4'
const cardMore = 'cursor-pointer py-2.5 text-[12.5px] text-text-3 transition-colors hover:text-success-text'
const focusGrid = computed(() => windowState.portrait
    ? 'grid-cols-[minmax(0,1fr)_90px_96px] gap-2 px-3.5 py-3'
    : 'grid-cols-[minmax(0,1fr)_140px_110px_100px_100px_90px] gap-6 p-3 @max-[1200px]/dashboard:gap-3 @max-[900px]/dashboard:grid-cols-[minmax(0,1fr)_100px_90px_90px] @max-[600px]/dashboard:grid-cols-[minmax(0,1fr)_86px_86px]')
/** 竖屏只留任务、负责人、截止时间；≤900 去掉项目和状态，≤600 再去掉优先级（display 为该格平时的显示方式） */
function wideCell(display = 'block') {
    return windowState.portrait ? 'hidden' : `${display} @max-[900px]/dashboard:hidden`
}
function priorityCell(display = 'block') {
    return windowState.portrait ? 'hidden' : `${display} @max-[600px]/dashboard:hidden`
}
</script>

<template>
    <div class="flex flex-col" :class="windowState.portrait ? 'gap-3.5' : 'gap-10'">
        <!-- 核心指标 -->
        <ul class="grid grid-cols-4 gap-6 @max-[900px]/dashboard:gap-3 @max-[600px]/dashboard:grid-cols-2" :class="windowState.portrait && 'grid-cols-2! gap-2.5!'">
            <li
                v-for="card in cards"
                :key="card.type"
                class="flex min-w-0 flex-col justify-center rounded-xl"
                :class="[card.bg, windowState.portrait ? 'min-h-24 gap-2 px-3.5 py-3' : 'min-h-[124px] gap-3 px-6 py-5', card.type === 'completed' ? 'cursor-default' : 'cursor-pointer transition-shadow hover:shadow-[inset_0_0_0_2px_color-mix(in_srgb,var(--color-on-accent)_40%,transparent)]']"
                :title="card.title || undefined"
                @click="onCard(card.type)"
            >
                <div class="text-[14px] leading-4 text-on-accent/85">{{ card.label }}</div>
                <div class="flex flex-wrap items-center gap-4">
                    <span class="max-w-full font-bold wrap-anywhere tabular-nums text-on-accent" :class="windowState.portrait ? 'text-[26px] leading-10' : 'text-[48px] leading-14'">{{ card.num }}</span>
                    <span v-if="card.sub" class="rounded-full bg-on-accent/20 px-2 py-0.5 text-[12px] text-on-accent">{{ card.sub }}</span>
                </div>
            </li>
        </ul>
        <!-- 成员任务分配 + 优先级分布 -->
        <div class="grid grid-cols-2 gap-6 @max-[900px]/dashboard:grid-cols-1" :class="windowState.portrait && 'grid-cols-1!'">
            <div class="min-h-[348px] min-w-0 rounded-xl bg-dashboard-fill">
                <div :class="cardHead">
                    <span class="shrink-0 text-[16px] font-semibold text-text">{{ $L('成员任务分配') }}</span>
                    <span class="ml-auto flex gap-3.5 text-[14px] text-text-2 @max-[1200px]/dashboard:gap-2 @max-[1200px]/dashboard:text-[12px]">
                        <span v-for="type in STAGES" :key="type" class="flex items-center gap-[5px]"><i class="size-2.5 rounded-full" :class="STAGE_COLORS[type]" />{{ stageLabel(type) }}</span>
                    </span>
                </div>
                <div v-if="team.statsFirstLoading" class="flex min-h-[220px] items-center justify-center"><DooSpin /></div>
                <template v-else>
                    <ul
                        class="grid gap-x-3"
                        :class="windowState.portrait ? 'grid-cols-[26px_48px_minmax(48px,1fr)_fit-content(180px)] px-3.5 pt-0.5 pb-1.5' : 'grid-cols-[24px_60px_minmax(40px,1fr)_fit-content(180px)] px-6'"
                    >
                        <li
                            v-for="member in visibleMembers"
                            :key="member.userid"
                            class="col-span-full grid cursor-pointer grid-cols-subgrid items-center hover:bg-dashboard-fill"
                            :class="windowState.portrait ? 'py-[9px]' : 'py-2'"
                            @click="onMember(member)"
                        >
                            <UserAvatar :userid="member.userid" :size="24" />
                            <span class="truncate text-text" :class="windowState.portrait ? 'text-[15px]' : 'text-[13px]'">{{ member.nickname }}</span>
                            <DooPopover trigger="hover" placement="top" :open-delay="300" :disabled="isApp || touch || member.total === 0" class="min-w-0">
                                <span class="block h-1.5 overflow-hidden rounded-[5px] bg-dashboard-fill">
                                    <span class="flex h-full" :style="{width: memberBarWidth(member.total, memberMax)}">
                                        <i v-for="stage in stages(member)" :key="stage.type" class="h-full" :class="STAGE_COLORS[stage.type]" :style="{flex: stage.count}" />
                                    </span>
                                </span>
                                <template #content>
                                    <div class="flex min-w-[180px] flex-col gap-[7px] px-3 py-2.5 text-[12px] text-text">
                                        <span class="text-[11px] text-text-3">{{ $L('任务概况') }}</span>
                                        <div class="flex items-center justify-between gap-5">
                                            <span>{{ $L('未完成总数') }}</span>
                                            <strong class="font-medium whitespace-nowrap tabular-nums">{{ $L('(*) 项', member.total) }}</strong>
                                        </div>
                                        <div class="flex items-center justify-between gap-5 text-danger-text">
                                            <span>{{ $L('已超期') }}</span>
                                            <strong class="font-medium whitespace-nowrap tabular-nums">{{ $L('(*) 项', member.overdue) }} · {{ percent1(member.overdue, member.total) }}%</strong>
                                        </div>
                                        <span class="mt-0.5 border-t border-separator pt-[7px] text-[11px] text-text-3">{{ $L('流程阶段') }}</span>
                                        <div v-for="stage in stages(member)" :key="stage.type" class="flex items-center justify-between gap-5">
                                            <span class="flex items-center gap-1.5"><i class="size-2 rounded-xs" :class="STAGE_COLORS[stage.type]" />{{ stage.label }}</span>
                                            <strong class="font-medium whitespace-nowrap tabular-nums">{{ $L('(*) 项', stage.count) }} · {{ stage.percent }}%</strong>
                                        </div>
                                    </div>
                                </template>
                            </DooPopover>
                            <span class="min-w-0 truncate text-right whitespace-nowrap text-text-3 tabular-nums" :class="windowState.portrait ? 'text-[13px]' : 'text-[12px]'" :title="memberNum(member)">
                                <em v-if="member.overdue > 0" class="font-semibold text-danger-text not-italic">{{ $L('(*) 超期', member.overdue) }} · </em>{{ $L('(*) 项', member.total) }}
                            </span>
                        </li>
                        <li
                            v-if="(blocks.no_owner ?? 0) > 0"
                            class="col-span-full grid cursor-pointer grid-cols-subgrid items-center hover:bg-dashboard-fill"
                            :class="windowState.portrait ? 'py-[9px]' : 'py-2'"
                            @click="onNoOwner"
                        >
                            <span class="flex size-6 items-center justify-center rounded-full border-[1.5px] border-dashed border-border text-[11px] text-text-3">?</span>
                            <span class="truncate font-medium text-warning-text" :class="windowState.portrait ? 'text-[15px]' : 'text-[13px]'">{{ $L('未分配') }}</span>
                            <span class="block h-1.5 min-w-0 overflow-hidden rounded-[5px] bg-dashboard-fill">
                                <span
                                    class="block h-full bg-[repeating-linear-gradient(45deg,var(--color-dashboard-hatch-a)_0_4px,var(--color-dashboard-hatch-b)_4px_8px)]"
                                    :style="{width: memberBarWidth(blocks.no_owner ?? 0, memberMax)}"
                                />
                            </span>
                            <span class="text-right font-semibold whitespace-nowrap text-warning-text tabular-nums" :class="windowState.portrait ? 'text-[13px]' : 'text-[12px]'">{{ $L('(*) 项', blocks.no_owner) }}</span>
                        </li>
                    </ul>
                    <div v-if="members.length > MEMBER_LIMIT" :class="[cardMore, windowState.portrait ? 'px-3.5' : 'px-5']" @click="memberExpand = !memberExpand">
                        {{ memberExpand ? $L('收起') : `${$L('查看全部 (*) 人', members.length)} →` }}
                    </div>
                </template>
            </div>
            <div class="flex min-h-[348px] min-w-0 flex-col rounded-xl bg-dashboard-fill">
                <div :class="cardHead">
                    <span class="shrink-0 text-[16px] font-semibold text-text">{{ $L('优先级分布') }}</span>
                    <span v-if="!team.statsFirstLoading" class="text-[12px] text-text-3">{{ $L('未完成 (*) 项', blocks.uncompleted ?? 0) }}</span>
                </div>
                <div v-if="team.statsFirstLoading" class="flex min-h-[220px] items-center justify-center"><DooSpin /></div>
                <div v-else class="flex flex-1 flex-wrap items-center justify-center gap-6 p-6">
                    <PriorityDonut :items="priorities" :total="blocks.uncompleted ?? 0" @select="onPriority" />
                    <div class="flex min-w-0 flex-[1_1_210px] flex-col justify-center">
                        <button
                            v-for="item in visiblePriorities"
                            :key="item.level"
                            type="button"
                            class="flex w-full cursor-pointer flex-wrap items-center gap-2 py-[7px] text-left text-[14px] transition-opacity hover:opacity-75"
                            @click="onPriority(item)"
                        >
                            <i class="size-[7px] rounded-full" :style="{backgroundColor: item.color}" />
                            <span class="min-w-0 flex-1 wrap-anywhere text-text-2">{{ item.name }}</span>
                            <span class="font-semibold whitespace-nowrap text-text tabular-nums">{{ $L('(*) 项', item.num) }} · {{ item.percent }}%</span>
                        </button>
                        <div v-if="priorities.length > PRIORITY_LIMIT" class="mt-1.5 cursor-pointer text-[11.5px] text-text-3 transition-colors hover:text-success-text" @click="priorityExpand = !priorityExpand">
                            {{ priorityExpand ? $L('收起') : `${$L('查看全部 (*) 个优先级', priorities.length)} →` }}
                        </div>
                        <span v-if="priorities.length === 0" class="mt-1.5 text-[11.5px] text-text-3">{{ $L('暂无数据') }}</span>
                    </div>
                </div>
            </div>
        </div>
        <!-- 重点关注任务 -->
        <div :class="scrollReserved && 'min-h-[calc(100dvh-52px)]'">
            <div ref="focusCard" class="scroll-mt-3">
                <div class="mb-3 flex flex-wrap items-center gap-x-8 gap-y-1">
                    <span
                        v-for="chip in chips"
                        :key="chip.type"
                        class="max-w-full cursor-pointer border-b-2 text-[16px] wrap-anywhere"
                        :class="[windowState.portrait ? 'py-1' : 'py-3', !team.filter && dashboardPrefs.focus === chip.type ? 'border-primary font-semibold text-primary' : 'border-transparent text-text-2']"
                        @click="onFocus(chip.type)"
                    >{{ chip.label }} {{ chip.num }}</span>
                    <span
                        v-if="team.filter"
                        class="max-w-full cursor-pointer border-b-2 border-primary text-[16px] font-semibold wrap-anywhere text-primary"
                        :class="windowState.portrait ? 'py-1' : 'py-3'"
                        @click="team.clearFilter()"
                    >{{ team.filter.label }}<i class="ml-1.5 not-italic">×</i></span>
                </div>
                <div class="mb-2 grid min-h-[46px] items-center rounded-lg bg-dashboard-fill text-[14px] text-text-3" :class="focusGrid">
                    <span class="flex items-center gap-1"><DashboardIcon name="task" />{{ $L('任务') }}</span>
                    <span class="items-center gap-1" :class="wideCell('flex')"><DashboardIcon name="project" />{{ $L('项目') }}</span>
                    <span class="flex items-center gap-1"><DashboardIcon name="owner" />{{ $L('负责人') }}</span>
                    <span class="items-center gap-1" :class="priorityCell('flex')"><DashboardIcon name="priority" />{{ $L('优先级') }}</span>
                    <span class="flex items-center gap-1" :class="windowState.portrait && 'justify-end'"><DashboardIcon name="calendar" />{{ $L('截止时间') }}</span>
                    <span class="items-center gap-1" :class="wideCell('flex')"><DashboardIcon name="status" />{{ $L('状态') }}</span>
                </div>
                <div
                    v-for="item in list.list"
                    :key="item.id"
                    class="mb-2 grid min-h-12 cursor-pointer items-center rounded-lg bg-dashboard-fill text-[14px] hover:bg-dashboard-fill-pressed"
                    :class="focusGrid"
                    @click="runCommand('task.open', item.id)"
                >
                    <span class="truncate text-text" :class="windowState.portrait && 'text-[15px]'">{{ item.name }}</span>
                    <span class="truncate text-[12.5px] text-text-3" :class="wideCell()">{{ item.project_name }}</span>
                    <span class="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-text" :class="windowState.portrait ? 'text-[13px]' : 'text-[12.5px]'">
                        <template v-if="item.owner">
                            <UserAvatar :userid="item.owner.userid" :size="24" />
                            <span class="truncate">{{ item.owner.nickname }}</span>
                            <em v-if="item.owners.length > 1" class="shrink-0 text-[11px] text-text-3 not-italic">+{{ item.owners.length - 1 }}</em>
                        </template>
                        <template v-else>
                            <span class="flex size-5 shrink-0 items-center justify-center rounded-full border-[1.5px] border-dashed border-border text-[10px] text-text-3">?</span>
                            <em class="text-warning-text not-italic">{{ $L('待分配') }}</em>
                        </template>
                    </span>
                    <span class="min-w-0 items-center gap-[5px] text-[12px] text-text-3" :class="priorityCell('flex')">
                        <template v-if="item.p_name">
                            <i class="size-2 shrink-0 rounded-full bg-text-4" :style="{backgroundColor: item.p_color ?? undefined}" />
                            <span class="truncate">{{ item.p_name }}</span>
                        </template>
                        <template v-else>—</template>
                    </span>
                    <span class="truncate whitespace-nowrap" :class="[DEADLINE_TONES[deadlineTone(item.end_at, now)], windowState.portrait ? 'text-right text-[13px]' : 'text-[12.5px]']" :title="item.end_at ?? undefined">{{ deadlineText(item.end_at, now) || '—' }}</span>
                    <span class="max-w-full justify-self-start" :class="wideCell()"><StatusPill :task="item" /></span>
                </div>
                <div v-if="list.loading && !list.silent" class="flex min-h-[150px] items-center justify-center"><DooSpin /></div>
                <div v-else-if="list.list.length === 0" class="flex min-h-[150px] flex-col items-center justify-center gap-[7px] px-5 py-6 text-[12.5px] text-text-3">
                    <span class="mb-[3px] flex size-[34px] items-center justify-center rounded-full bg-success-soft text-[19px] text-success-text"><DooIcon :icon="Check" /></span>
                    <strong class="text-[13.5px] font-semibold text-text-2">{{ focusEmptyTitle(dashboardPrefs.focus, !!team.filter) }}</strong>
                    <span>{{ $L('可以切换上方条件查看其他任务') }}</span>
                </div>
                <div v-else-if="list.hasMore" :class="[cardMore, windowState.portrait ? 'px-3.5' : 'px-5']" @click="team.loadMore()">
                    {{ $L('加载更多') }}（{{ $L('还有 (*) 项', list.total - list.list.length) }}）→
                </div>
                <div v-else-if="list.total > PAGE_SIZE" class="py-2.5 text-[12.5px] text-text-3" :class="windowState.portrait ? 'px-3.5' : 'px-5'">{{ $L('全部显示完毕') }}</div>
            </div>
        </div>
    </div>
</template>
