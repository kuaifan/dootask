<script setup lang="ts">
/**
 * 个人视角 · 四象限布局：超期 / 今日到期 / 待完成 / 我协助的
 * - 每个象限先显示 7 条，可展开 / 收起；不足时底部填「全部显示完毕」（今日只有一项时换成鼓励语）
 * - 空象限显示插画；竖屏整个象限都没有优先级 / 截止时间时去掉对应栏
 */
import {reactive} from 'vue'
import {ChevronDown} from 'lucide-vue-next'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import {taskBgColor} from '@/task/colors'
import TaskMenu from '@/task/TaskMenu.vue'
import type {Task} from '@/task/types'
import UserAvatar from '@/user/UserAvatar.vue'
import type {Dayjs} from '@/utils/dayjs'
import {emptyColumns, useDashboardGroups, type DashboardGroup} from './groups'
import {deadlineText, deadlineTone, groupTitle, ownerUserid, quadEmptyText, type GroupType} from './rules'
import StatusPill from './StatusPill.vue'
import {DEADLINE_TONES, GROUP_TONES} from './tones'

const QUAD_LIMIT = 7

const {now} = defineProps<{
    now: Dayjs
}>()

const {quadGroups} = useDashboardGroups()
const expanded = reactive(new Set<GroupType>())

function visibleList(group: DashboardGroup) {
    return expanded.has(group.type) ? group.list : group.list.slice(0, QUAD_LIMIT)
}

function toggleExpand(type: GroupType) {
    if (expanded.has(type)) {
        expanded.delete(type)
    } else {
        expanded.add(type)
    }
}

function hidden(group: DashboardGroup) {
    return windowState.portrait ? emptyColumns(visibleList(group)) : {noPriority: false, noEnd: false}
}

function openMenu(event: MouseEvent, task: Task) {
    runCommand('task.operation', {target: event.currentTarget as Element, task, keepCompleted: true})
}

function titleTone(type: GroupType) {
    return type === 'assist' ? 'text-dashboard-grey-text' : GROUP_TONES[type].title
}
</script>

<template>
    <div class="grid grid-cols-2 gap-6 @max-[760px]/dashboard:grid-cols-1" :class="windowState.portrait && 'grid-cols-1!'">
        <div
            v-for="group in quadGroups"
            :key="group.type"
            class="flex min-w-0 flex-col rounded-xl bg-dashboard-fill"
            :class="windowState.portrait ? 'p-2' : 'min-h-[431px] p-4'"
        >
            <div class="flex min-h-[39px] items-center px-3 py-2 text-[16px] font-semibold" :class="titleTone(group.type)">
                <i class="mr-3 h-4 w-[3px] shrink-0" :class="GROUP_TONES[group.type].dot" />
                <span>{{ groupTitle(group.type) }}</span>
                <span class="tabular-nums">（{{ group.count }}）</span>
            </div>
            <div
                v-for="task in visibleList(group)"
                :key="task.id"
                class="flex min-h-[46px] cursor-pointer items-center gap-3 rounded-lg py-[11px] hover:bg-dashboard-fill-pressed @max-[1200px]/dashboard:gap-2"
                :class="windowState.portrait ? 'px-3.5 text-[15px]' : 'px-3 text-[14px]'"
                :style="task.color ? {backgroundColor: taskBgColor(task.color)} : undefined"
                @click="runCommand('task.open', task.id)"
            >
                <span class="flex size-6 shrink-0 items-center justify-center text-[18px]" @click.stop>
                    <UserAvatar v-if="group.type === 'assist' && ownerUserid(task)" :userid="ownerUserid(task)" :size="22" />
                    <TaskMenu v-else :task="task" keep-completed />
                </span>
                <span class="min-w-0 flex-1 truncate text-text" :class="task.complete_at && 'line-through opacity-50'">{{ task.name }}</span>
                <span
                    class="w-[30px] shrink-0 text-[11.5px] text-text-3 tabular-nums"
                    :class="windowState.portrait ? 'hidden' : '@max-[1200px]/dashboard:hidden'"
                >{{ task.sub_num ? `${task.sub_complete ?? 0}/${task.sub_num}` : '—' }}</span>
                <span
                    v-if="!hidden(group).noPriority"
                    class="flex shrink-0 items-center gap-1 text-[12px] text-text-2"
                    :class="windowState.portrait ? 'w-4' : 'w-[100px] @max-[1200px]/dashboard:w-4'"
                    :title="task.p_name ?? undefined"
                >
                    <i v-if="task.p_name" class="size-2 shrink-0 rounded-full bg-text-4" :style="{backgroundColor: task.p_color ?? undefined}" />
                    <span class="truncate" :class="windowState.portrait ? 'hidden' : '@max-[1200px]/dashboard:hidden'">{{ task.p_name || '—' }}</span>
                </span>
                <span
                    v-if="!hidden(group).noEnd"
                    class="w-[76px] min-w-0 shrink-0 truncate whitespace-nowrap"
                    :class="[DEADLINE_TONES[deadlineTone(task.end_at, now)], windowState.portrait ? 'text-right text-[13px]' : 'text-[12px]']"
                    :title="task.end_at ?? undefined"
                >{{ deadlineText(task.end_at, now) || (windowState.portrait ? '' : '—') }}</span>
                <StatusPill v-if="!windowState.portrait" :task="task" class="w-[84px] shrink-0 cursor-pointer text-center" @click.stop="openMenu($event, task)" />
            </div>
            <div v-if="group.list.length === 0" class="flex flex-1 flex-col items-center justify-center gap-3 px-5 pt-10 pb-16 text-[14px] text-text-2">
                <span class="relative block size-[150px] shrink-0">
                    <img class="absolute top-3 left-0.5 h-[123px] w-[147px] dark:hidden" :src="apiUrl('../images/dashboard/empty.svg')" alt="">
                    <img class="absolute inset-0 hidden size-[150px] opacity-60 dark:block" :src="apiUrl('../images/dashboard/empty-black.svg')" alt="">
                </span>
                <span>{{ quadEmptyText(group.type) }}</span>
            </div>
            <div v-else-if="group.list.length <= QUAD_LIMIT" class="flex flex-1 items-center justify-center px-5 py-9 text-[12.5px] text-text-3">
                {{ group.type === 'today' && group.list.length === 1 ? $L('今天只有这一项，处理完就轻松了') : $L('全部显示完毕') }}
            </div>
            <div
                v-else
                class="mt-auto flex cursor-pointer items-center gap-2 py-2.5 text-[12.5px] text-text-3 transition-colors hover:text-success-text"
                :class="windowState.portrait ? 'px-3.5' : 'px-5'"
                @click="toggleExpand(group.type)"
            >
                {{ expanded.has(group.type) ? $L('收起') : $L('展开显示更多') }}
                <DooIcon :icon="ChevronDown" class="text-[12px] transition-transform" :class="expanded.has(group.type) && 'rotate-180'" />
            </div>
        </div>
    </div>
</template>
