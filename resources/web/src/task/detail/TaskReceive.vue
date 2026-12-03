<script setup lang="ts">
/**
 * 任务还没有负责人时的「领取任务」提示条：点按钮弹出气泡，确认计划时间后把自己设为负责人
 * - 打开时带出任务现有的计划时间；领取前任务已被别人领了、或没设时间时提示
 * - open()：从外面直接弹出（看板卡片、表格行上的「领取任务」）
 */
import {ref} from 'vue'
import {CircleQuestionMark} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import {useUserStore} from '@/user/store'
import {updateTask} from '../actions'
import {useTaskStore} from '../store'
import {timeShortcuts, TIME_FORMAT} from '../times'
import type {Task} from '../types'
import {pickedTimes} from './times-edit'

const {task} = defineProps<{
    task: Task
}>()

const user = useUserStore()
const taskStore = useTaskStore()
const show = ref(false)
const loading = ref(false)
const timeValue = ref<string[]>([])

function open() {
    timeValue.value = task.start_at && task.end_at ? [task.start_at, task.end_at] : []
    show.value = true
}

function onOpen(value: boolean) {
    if (value) {
        open()
    } else {
        show.value = false
    }
}

async function receive() {
    if ((task.task_user ?? []).some(item => item.owner === 1)) {
        void dialog.error($L('任务已被领取'))
        return
    }
    const times = pickedTimes(timeValue.value)
    if (times.length < 2) {
        void dialog.error($L('请设置计划时间'))
        return
    }
    loading.value = true
    try {
        const result = await updateTask({task_id: task.id, owner: [user.userId], times})
        if (result) {
            show.value = false
            toast.success(result.msg)
            await taskStore.loadOne(task.id, {archived: 'all'})
        }
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

defineExpose({open})
</script>

<template>
    <DooAlert type="warning" show-icon class="mt-[18px]">
        <span>{{ $L('该任务尚未被领取，点击这里') }}</span>
        <DooPopover :open="show" trigger="manual" placement="bottom" @update:open="onOpen">
            <DooButton type="primary" size="small" class="ml-2" @click="open">{{ $L('领取任务') }}</DooButton>
            <template #content>
                <div class="px-4 pt-4 pb-3.5">
                    <div class="mb-3 flex items-center gap-1.5 font-medium text-text">
                        <DooIcon :icon="CircleQuestionMark" class="text-[16px] text-warning" />
                        {{ $L('确认计划时间领取任务') }}
                    </div>
                    <DooDatePicker
                        v-model="timeValue"
                        type="datetimerange"
                        :format="TIME_FORMAT"
                        :value-format="TIME_FORMAT"
                        :shortcuts="timeShortcuts()"
                        :clearable="false"
                        :placeholder="$L('请设置计划时间')"
                        class="w-[280px]"
                    />
                    <div class="mt-3 flex justify-end gap-2">
                        <DooButton type="text" size="small" @click="show = false">{{ $L('取消') }}</DooButton>
                        <DooButton type="primary" size="small" :loading @click="receive">{{ $L('确定') }}</DooButton>
                    </div>
                </div>
            </template>
        </DooPopover>
    </DooAlert>
</template>
