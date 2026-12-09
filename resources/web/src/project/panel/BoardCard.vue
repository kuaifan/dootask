<script setup lang="ts">
/**
 * 看板里的一张任务卡片：工作流状态 + 名称、操作菜单；未完成的再显示描述、标签、负责人、附件 / 消息数、子任务进度、到期倒计时、优先级色条
 * 不在可视区附近时只渲染同高的空卡片（visible / height 由列表的按需渲染给）
 */
import {computed} from 'vue'
import {Clock, Ellipsis, Link, MessageCircle} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {taskBgColor} from '@/task/colors'
import {useCountdown} from '@/task/countdown'
import type {DisplayTask} from '@/task/rules'
import TaskFlowTag from '@/task/TaskFlowTag.vue'
import TaskMenu from '@/task/TaskMenu.vue'
import TaskTags from '@/task/TaskTags.vue'
import UserAvatar from '@/user/UserAvatar.vue'
import FieldValueDisplay from '../fields/FieldValueDisplay.vue'
import {isFieldValueEmpty, taskFieldValue} from '../fields/format'
import {useProjectFieldStore} from '../fields/store'
import {htmlText} from './board'

const {task, readonly, hidden, visible, height} = defineProps<{
    task: DisplayTask
    readonly: boolean
    /** 被筛选 / 搜索 / 不显示已完成隐藏 */
    hidden: boolean
    visible: boolean
    /** 不渲染时的占位高度 */
    height: number
}>()

const countdown = useCountdown()
const fieldStore = useProjectFieldStore()

const bg = computed(() => taskBgColor(task.color))
const owners = computed(() => (task.task_user ?? []).filter(({owner}) => owner === 1))
const desc = computed(() => task.desc ? htmlText(task.desc) : '')
const cardFields = computed(() => {
    if (task.parent_id > 0) {
        return []
    }
    return fieldStore.cardFields(task.project_id)
        .map(field => ({field, value: taskFieldValue(task, field.id)}))
        .filter(({field, value}) => !isFieldValueEmpty(field, value))
        .slice(0, 4)
})

function openTask() {
    runCommand('task.open', task.id)
}

function openMenu(event: MouseEvent) {
    if (readonly) {
        return
    }
    runCommand('task.operation', {target: event.currentTarget as Element, task})
}
</script>

<template>
    <li
        :data-task-id="task.id"
        :data-complete="task.complete_at ? '' : undefined"
        class="relative mx-2.5 mt-4 cursor-pointer rounded-xl bg-surface p-3 transition-[box-shadow,opacity] hover:shadow-md"
        :class="[task.complete_at && 'opacity-50 hover:opacity-80', hidden && 'hidden']"
        :style="{backgroundColor: bg || undefined, height: visible ? undefined : `${height}px`}"
        @click="openTask"
    >
        <template v-if="visible">
            <div class="flex items-start">
                <div class="min-w-0 flex-1 pt-px" :class="task.desc && 'font-semibold'">
                    <TaskFlowTag
                        v-if="task.flow_item_name"
                        class="float-left mr-1 overflow-hidden"
                        large
                        :name="task.flow_item_name"
                        :status="task.flow_item_status"
                        :color="task.flow_item_color"
                        @click.stop="openMenu"
                    />
                    <p class="leading-normal wrap-break-word whitespace-pre-wrap text-text" :class="task.complete_at && 'line-through'">{{ task.name }}</p>
                </div>
                <div v-if="!readonly" class="ml-2 flex h-[22px] shrink-0 items-center" @click.stop>
                    <TaskMenu class="text-[22px]!" :task="task" :icon="Ellipsis" />
                </div>
            </div>
            <template v-if="!task.complete_at">
                <p v-if="desc" class="mt-2.5 truncate leading-5 text-text-3">{{ desc }}</p>
                <TaskTags v-if="task.task_tag?.length" class="mt-2.5" :tags="task.task_tag" />
                <div v-if="cardFields.length > 0" class="mt-2 flex flex-wrap gap-1.5">
                    <span
                        v-for="item in cardFields"
                        :key="item.field.id"
                        class="inline-flex max-w-full items-center gap-1 rounded bg-fill px-1.5 py-0.5 text-[11px] leading-4 text-text-2"
                    >
                        <span class="shrink-0 text-text-3">{{ item.field.name }}:</span>
                        <FieldValueDisplay :field="item.field" :value="item.value" compact class="min-w-0 truncate" />
                    </span>
                </div>
                <div class="mt-2.5 flex items-center">
                    <ul class="mr-6 flex min-w-0 flex-1 items-center overflow-auto pl-1.5">
                        <li v-for="user in owners" :key="user.userid" class="-ml-1.5 shrink-0">
                            <span class="flex rounded-full border-2 border-surface" :style="bg ? {borderColor: bg} : undefined">
                                <UserAvatar :userid="user.userid" :size="28" />
                            </span>
                        </li>
                        <li v-if="owners.length === 0 && !readonly" class="-ml-1.5 shrink-0">
                            <DooButton type="primary" size="small" plain @click.stop="runCommand('task.receive', task.id)">{{ $L('领取任务') }}</DooButton>
                        </li>
                    </ul>
                    <div v-if="task.file_num" class="ml-1.5 flex shrink-0 items-center text-[12px] text-text-3">
                        {{ task.file_num }}<DooIcon :icon="Link" class="ml-0.5 text-[13px]" />
                    </div>
                    <div v-if="task.msg_num" class="ml-1.5 flex shrink-0 items-center text-[12px] text-text-3">
                        {{ task.msg_num }}<DooIcon :icon="MessageCircle" class="ml-0.5 text-[13px]" />
                    </div>
                </div>
                <div class="mt-2.5 flex items-center justify-end">
                    <span v-if="task.sub_num" class="mr-2 shrink-0 text-[12px] text-text-3">{{ task.sub_complete ?? 0 }}/{{ task.sub_num }}</span>
                    <DooProgress class="min-w-0 flex-1" :percent="task.percent ?? 0" :stroke-width="6" />
                    <span
                        v-if="task.end_at"
                        v-tooltip="task.end_at"
                        class="ml-[18px] flex shrink-0 items-center rounded-[3px] px-[3px] text-[12px]"
                        :class="task.overdue ? 'bg-danger font-semibold text-on-accent' : task.today ? 'bg-warning font-medium text-on-accent' : 'bg-fill-pressed text-text-3'"
                    >
                        <DooIcon :icon="Clock" class="mr-[3px]" />{{ countdown(task.end_at) }}
                    </span>
                </div>
                <em v-if="task.p_name" class="absolute top-3 left-0 h-[42px] max-h-1/2 w-[3px] rounded-[2px]" :style="{backgroundColor: task.p_color ?? undefined}" />
            </template>
        </template>
    </li>
</template>
