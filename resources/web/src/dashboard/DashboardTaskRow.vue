<script setup lang="ts">
/**
 * 横屏列表布局的任务行：状态圆圈（我协助的显示负责人头像）、名称、子任务进度、项目、优先级、截止时间、工作流状态
 * 列宽和窄屏隐藏哪些栏由 ROW_LAYOUT 决定（与表头共用）
 */
import {computed} from 'vue'
import {$L} from '@/i18n'
import {useProjectStore} from '@/project/store'
import {runCommand} from '@/shell/commands'
import {taskBgColor} from '@/task/colors'
import type {DisplayTask} from '@/task/rules'
import TaskFlowTag from '@/task/TaskFlowTag.vue'
import TaskMenu from '@/task/TaskMenu.vue'
import type {Task} from '@/task/types'
import UserAvatar from '@/user/UserAvatar.vue'
import type {Dayjs} from '@/utils/dayjs'
import {deadlineText, deadlineTone, ownerUserid} from './rules'
import {ROW_LAYOUT as layout} from './row-layout'
import StatusPill from './StatusPill.vue'
import {DEADLINE_TONES} from './tones'

const {task, now, assist = false} = defineProps<{
    task: Task | DisplayTask
    now: Dayjs
    /** 我协助的：左侧显示负责人头像 */
    assist?: boolean
}>()

const projectStore = useProjectStore()

const owner = computed(() => assist ? ownerUserid(task) : 0)
const subMine = computed(() => Array.isArray(task.sub_my) ? task.sub_my.length : 0)
const subPercent = computed(() => task.sub_num ? Math.min((task.sub_complete ?? 0) / task.sub_num * 100, 100) : 0)
const deadline = computed(() => deadlineText(task.end_at, now))

function openMenu(event: MouseEvent) {
    runCommand('task.operation', {target: event.currentTarget as Element, task, keepCompleted: true})
}
</script>

<template>
    <div
        class="grid min-h-[46px] cursor-pointer items-center rounded-lg bg-dashboard-fill py-[11px] text-[14px] hover:bg-dashboard-fill-pressed"
        :class="layout.grid"
        :style="task.color ? {backgroundColor: taskBgColor(task.color)} : undefined"
        @click="runCommand('task.open', task.id)"
    >
        <span class="flex size-6 items-center justify-center text-[18px]" @click.stop>
            <UserAvatar v-if="owner" :userid="owner" :size="22" />
            <TaskMenu v-else :task="task" keep-completed />
        </span>
        <!-- 横排 flex 让状态胶囊、标签与标题垂直居中（胶囊带 truncate，按基线排会整体上浮） -->
        <span class="flex min-w-0 items-center text-text" :class="task.complete_at && 'opacity-50'">
            <span class="flex shrink-0" :class="layout.nameStatus"><StatusPill :task="task" class="mr-1 cursor-pointer px-[7px]! py-px! text-[11px]!" @click.stop="openMenu" /></span>
            <TaskFlowTag v-if="task.sub_top === true" class="mr-[3px]" :name="$L('子任务')" />
            <TaskFlowTag v-if="subMine > 0" class="mr-[3px]" :name="`+${subMine}`" />
            <span class="min-w-0 truncate" :class="task.complete_at && 'line-through'">{{ task.name }}</span>
        </span>
        <span class="items-center gap-1.5 text-text-3" :class="layout.mid">
            <template v-if="task.sub_num">
                <em class="text-[11.5px] tabular-nums not-italic">{{ task.sub_complete ?? 0 }}/{{ task.sub_num }}</em>
                <i class="h-1.5 min-w-0 flex-1 overflow-hidden rounded-xs bg-dashboard-fill"><b class="block h-full bg-dashboard-blue" :style="{width: `${subPercent}%`}" /></i>
            </template>
            <template v-else>—</template>
        </span>
        <span class="truncate text-[12.5px] text-text-3" :class="layout.midText">{{ projectStore.find(task.project_id)?.name }}</span>
        <span class="items-center gap-[5px] text-[12px] text-text-3" :class="layout.narrow">
            <template v-if="task.p_name">
                <i class="size-2 shrink-0 rounded-full bg-text-4" :style="{backgroundColor: task.p_color ?? undefined}" />
                <span class="truncate">{{ task.p_name }}</span>
            </template>
            <template v-else>—</template>
        </span>
        <span class="truncate text-left text-[12.5px] whitespace-nowrap" :class="DEADLINE_TONES[deadlineTone(task.end_at, now)]" :title="task.end_at ?? undefined">
            {{ deadline || '—' }}
        </span>
        <span class="max-w-full items-center justify-self-start" :class="layout.narrow">
            <StatusPill :task="task" class="cursor-pointer" @click.stop="openMenu" />
        </span>
    </div>
</template>
