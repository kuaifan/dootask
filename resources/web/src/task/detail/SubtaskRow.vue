<script setup lang="ts">
/**
 * 任务详情里的一行子任务：状态圈（点开操作菜单）、工作流状态、名称（就地编辑，回车 / 失焦保存）、计划时间、负责人
 * - 子任务时间跟主任务一样时不显示，只在悬停时露出时钟图标；不一样时显示倒计时（今天到期黄、超期红）
 * - checkUpdate(save)：名称有没有改（Ctrl+S、关闭详情前检查），save 时顺便保存；暂停失焦保存时（见 edit.ts）失焦不保存
 */
import {computed, inject, ref, watch} from 'vue'
import {Clock} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {toast} from '@/ui/toast'
import UserSelect from '@/user/select/UserSelect.vue'
import {updateTask} from '../actions'
import {useCountdown} from '../countdown'
import TaskFlowTag from '../TaskFlowTag.vue'
import TaskMenu from '../TaskMenu.vue'
import {TIME_FORMAT} from '../times'
import type {Task} from '../types'
import {BLUR_SAVE_PAUSED} from './edit'
import {pickedTimes, useTimesEdit} from './times-edit'

const {task, parent, readonly = false} = defineProps<{
    task: Task
    parent: Task
    readonly?: boolean
}>()

const countdown = useCountdown()
const editTimes = useTimesEdit()
const blurPaused = inject(BLUR_SAVE_PAUSED, ref(false))

const name = ref(task.name)
watch(() => task.name, value => (name.value = value))

const owners = computed(() => (task.task_user ?? []).filter(user => user.owner === 1).map(user => user.userid))
/** 时间和主任务不同才显示 */
const showTime = computed(() => !task.complete_at && !!task.end_at && task.end_at !== parent.end_at)

const timeOpen = ref(false)
const timeValue = ref<string[]>([])
watch(timeOpen, open => {
    if (open) {
        timeValue.value = task.start_at && task.end_at ? [task.start_at, task.end_at] : []
    }
})

function nameChanged() {
    return !!name.value.trim() && name.value !== task.name
}

async function saveName() {
    if (readonly) {
        return
    }
    if (!name.value.trim()) {
        name.value = task.name
        return
    }
    if (!nameChanged()) {
        return
    }
    try {
        const result = await updateTask({task_id: task.id, name: name.value})
        if (result) {
            toast.success(result.msg)
        }
    } catch (error) {
        alertApiError(error)
    }
}

function onEnter(event: KeyboardEvent) {
    if (!event.shiftKey) {
        event.preventDefault()
        void saveName()
    }
}

function onTimeOk() {
    void editTimes(task, pickedTimes(timeValue.value), {followParent: !showTime.value})
}

function onTimeClear() {
    void editTimes(task, [], {followParent: !showTime.value})
}

async function onOwner(keys: Array<number | string>) {
    const userids = keys.map(Number)
    if (userids.join() === owners.value.join()) {
        return
    }
    try {
        const result = await updateTask({task_id: task.id, owner: userids.length > 0 ? userids : ''})
        if (result) {
            toast.success(result.msg)
        }
    } catch (error) {
        alertApiError(error)
        return false
    }
}

function checkUpdate(save: boolean): boolean {
    if (!nameChanged()) {
        return false
    }
    if (save) {
        void saveName()
    }
    return true
}

defineExpose({checkUpdate})
</script>

<template>
    <li class="group/sub flex items-start">
        <TaskMenu :task class="mr-1.5 h-[26px] text-[16px]">
            <TaskFlowTag v-if="task.flow_item_name" :name="task.flow_item_name" :status="task.flow_item_status" :color="task.flow_item_color" />
        </TaskMenu>
        <DooInput
            v-model="name"
            type="textarea"
            plain
            :rows="1"
            :autosize="{minRows: 1, maxRows: 8}"
            :maxlength="255"
            :readonly
            class="-my-0.5 min-w-20 flex-1 [&_textarea]:py-1 [&_textarea]:leading-5"
            @keydown.enter="onEnter"
            @blur="!blurPaused && saveName()"
        />
        <DooDatePicker
            v-if="!readonly"
            v-model="timeValue"
            v-model:open="timeOpen"
            type="datetimerange"
            :format="TIME_FORMAT"
            :value-format="TIME_FORMAT"
            placement="bottom-end"
            confirm
            @ok="onTimeOk"
            @clear="onTimeClear"
        >
            <span
                v-if="showTime"
                class="ml-2 flex h-[26px] shrink-0 cursor-pointer items-center text-[13px] text-text-3"
                :class="{'font-medium text-warning-text': task.today, 'font-semibold text-danger-text': task.overdue}"
            >{{ countdown(task.end_at!) }}</span>
            <span v-else class="ml-2 flex h-[26px] shrink-0 cursor-pointer items-center text-[18px] text-text-3 opacity-0 transition-opacity group-hover/sub:opacity-70">
                <DooIcon :icon="Clock" />
            </span>
        </DooDatePicker>
        <span
            v-else-if="showTime"
            class="ml-2 flex h-[26px] shrink-0 items-center text-[13px] text-text-3"
            :class="{'font-medium text-warning-text': task.today, 'font-semibold text-danger-text': task.overdue}"
        >{{ countdown(task.end_at!) }}</span>
        <UserSelect
            v-if="!readonly || owners.length > 0"
            :model-value="owners"
            :avatar-size="20"
            :multiple-max="10"
            :title="$L('修改负责人')"
            :add-icon="false"
            :project-id="task.project_id"
            :disabled="readonly"
            :before-submit="onOwner"
            class="ml-2 flex h-[26px] max-w-[30%] shrink-0 items-center justify-end"
        />
    </li>
</template>
