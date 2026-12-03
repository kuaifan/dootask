<script setup lang="ts">
/**
 * 竖屏列表布局的任务行：通栏，分隔线从文字处开始
 * - 左：状态圆圈（我协助的显示负责人头像）
 * - 中：标题（前置子任务标记）/ 状态圆点 + 状态名 · 项目名
 * - 右：截止时间
 * - 点左侧圆圈或长按整行弹出任务操作菜单，点其他位置打开任务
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
import {createLongPress} from '@/ui/long-press'
import UserAvatar from '@/user/UserAvatar.vue'
import type {Dayjs} from '@/utils/dayjs'
import {deadlineText, deadlineTone, ownerUserid} from './rules'
import {taskStatus} from './status'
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
const status = computed(() => taskStatus(task))
const project = computed(() => projectStore.find(task.project_id)?.name ?? '')
const deadline = computed(() => deadlineText(task.end_at, now))

const press = createLongPress((_, target) => runCommand('task.operation', {target, task, keepCompleted: true}))
</script>

<template>
    <div
        class="group/row flex cursor-pointer items-center gap-3 pl-4 active:bg-dashboard-fill-pressed"
        :style="task.color ? {backgroundColor: taskBgColor(task.color)} : undefined"
        @click="runCommand('task.open', task.id)"
        @contextmenu.prevent
        @pointerdown="press.down"
        @pointermove="press.cancel"
        @pointerup="press.cancel"
        @pointercancel="press.cancel"
    >
        <span class="flex size-7 shrink-0 items-center justify-center" @click.stop>
            <UserAvatar v-if="owner" :userid="owner" :size="28" />
            <TaskMenu v-else class="text-[22px]!" :task="task" keep-completed />
        </span>
        <div class="relative flex min-w-0 flex-1 items-center gap-2.5 py-3 pr-4 group-not-first/row:before:absolute group-not-first/row:before:inset-x-0 group-not-first/row:before:top-0 group-not-first/row:before:h-px group-not-first/row:before:origin-top group-not-first/row:before:scale-y-50 group-not-first/row:before:bg-fill-pressed">
            <div class="min-w-0 flex-1" :class="task.complete_at && 'opacity-50'">
                <div class="flex items-center gap-[3px] text-[15px] leading-[21px] text-text">
                    <TaskFlowTag v-if="task.sub_top === true" :name="$L('子任务')" />
                    <TaskFlowTag v-if="subMine > 0" :name="`+${subMine}`" />
                    <span class="min-w-0 truncate" :class="task.complete_at && 'line-through'">{{ task.name }}</span>
                </div>
                <div class="mt-1 flex items-center gap-1.5 text-[13px] leading-[18px] text-text-3">
                    <span
                        class="flex max-w-[50%] shrink-0 items-center gap-1.5"
                        :style="status.tone ? {'--flow-tone': status.tone} : undefined"
                    >
                        <i class="size-1.75 shrink-0 rounded-full" :class="status.tone ? 'bg-(--flow-tone)' : 'bg-text-4'" />
                        <span class="truncate" :class="status.tone && 'text-(--flow-tone)'">{{ status.label }}</span>
                    </span>
                    <template v-if="project">
                        <span class="opacity-40">/</span>
                        <span class="truncate">{{ project }}</span>
                    </template>
                </div>
            </div>
            <span v-if="deadline" class="shrink-0 text-[13px] whitespace-nowrap" :class="DEADLINE_TONES[deadlineTone(task.end_at, now)]" :title="task.end_at ?? undefined">{{ deadline }}</span>
        </div>
    </div>
</template>
