<script setup lang="ts">
/**
 * 跟进卡（主动消息「跟进我派出的事」）：一个我派给别人、快到期或已逾期、两天没人动过的任务
 * - 「提醒 TA」展开可改的文字，确认后以我的名义发到任务讨论区（@负责人），再 submit('followup_remind')
 * - 「延期一天」按任务当前时间把截止往后挪一天（改任务接口，按我的权限校验），再 submit('followup_delay')
 * - 「不用管」之后不再跟进这个任务
 */
import {computed, ref} from 'vue'
import {CircleCheck} from 'lucide-vue-next'
import {toastApiError} from '@/api/feedback'
import type {DootaskLinkType} from '@/app/dootask-link'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import {updateTask} from '@/task/actions'
import DooButton from '@/ui/DooButton.vue'
import DooIcon from '@/ui/DooIcon.vue'
import DooInput from '@/ui/DooInput.vue'
import {toast} from '@/ui/toast'
import {loadPostpone, postRemind, taskDialogId} from './followup'
import type {CardState, FollowupData} from './types'

const {data, state, canAct, submit, beforeNavigate} = defineProps<{
    data: FollowupData
    state: CardState | null
    canAct: boolean
    submit: (action: string, params?: Record<string, unknown>) => Promise<void>
    beforeNavigate?: (type: DootaskLinkType) => void
}>()

const busy = ref('')
const editing = ref(false)
const text = ref('')
const status = computed(() => state?.status ?? '')
const taskId = computed(() => data.task_id ?? 0)
const owners = computed(() => data.owners ?? [])

async function act(name: string, run: () => Promise<void>) {
    if (busy.value) {
        return
    }
    busy.value = name
    try {
        await run()
    } catch (error) {
        toastApiError(error)
    } finally {
        busy.value = ''
    }
}

function openTask() {
    beforeNavigate?.('task')
    runCommand('task.open', taskId.value)
}

function startRemind() {
    text.value = data.remind ?? ''
    editing.value = true
}

function sendRemind() {
    const content = text.value.trim()
    if (!content) {
        return
    }
    void act('remind', async () => {
        await submit('followup_remind', {msg_id: await postRemind(taskId.value, content, owners.value)})
        editing.value = false
        toast.success($L('已提醒'))
    })
}

function delay() {
    void act('delay', async () => {
        const {task, times} = await loadPostpone(taskId.value)
        if (!times || !await updateTask({task_id: task.id, times})) {
            return
        }
        await submit('followup_delay')
        toast.success($L('已延期到 (*)', times[1].slice(0, 16)))
    })
}

function ignore() {
    void act('ignore', () => submit('followup_ignore'))
}

function locateRemind() {
    const msgId = state?.msg_id
    if (!msgId) {
        return
    }
    void act('locate', async () => {
        const dialogId = await taskDialogId(taskId.value)
        beforeNavigate?.('message')
        runCommand('dialog.locate', {dialogId, msgId})
    })
}
</script>

<template>
    <div class="text-sm">
        <button type="button" class="block max-w-full truncate text-left font-medium text-text hover:text-primary" @click="openTask">{{ data.name }}</button>
        <div class="mt-1 text-xs text-text-3">
            <span v-if="data.project">{{ data.project }} · </span>
            <span :class="data.overdue && 'text-danger'">{{ data.overdue ? $L('已逾期，截止 (*)', data.end_at ?? '') : $L('截止 (*)', data.end_at ?? '') }}</span>
        </div>
        <div class="mt-1 truncate text-xs text-text-3">
            {{ $L('负责人') }}：{{ owners.map(owner => owner.nickname).join(', ') }}
            <span v-if="data.last_active"> · {{ $L('最后动静 (*)', data.last_active) }}</span>
        </div>
        <div v-if="editing" class="mt-2">
            <DooInput v-model="text" type="textarea" :autosize="{minRows: 2, maxRows: 6}" :maxlength="500" />
            <div class="mt-2 flex justify-end gap-2">
                <DooButton size="small" :disabled="busy === 'remind'" @click="editing = false">{{ $L('取消') }}</DooButton>
                <DooButton size="small" type="primary" :loading="busy === 'remind'" :disabled="!text.trim()" @click="sendRemind">{{ $L('发送') }}</DooButton>
            </div>
        </div>
        <div v-else class="mt-2 flex items-center justify-end gap-2">
            <template v-if="status === 'reminded'">
                <DooIcon :icon="CircleCheck" solid class="text-success" />
                <span class="text-xs text-text-3">{{ $L('已提醒') }}</span>
                <DooButton size="small" :loading="busy === 'locate'" @click="locateRemind">{{ $L('查看') }}</DooButton>
            </template>
            <template v-else-if="status === 'delayed'">
                <DooIcon :icon="CircleCheck" solid class="text-success" />
                <span class="text-xs text-text-3">{{ $L('已延期到 (*)', state?.end_at ?? '') }}</span>
            </template>
            <span v-else-if="status === 'ignored'" class="text-xs text-text-3">{{ $L('不再跟进这个任务') }}</span>
            <template v-else-if="canAct">
                <DooButton size="small" :disabled="!!busy" @click="ignore">{{ $L('不用管') }}</DooButton>
                <DooButton size="small" :loading="busy === 'delay'" :disabled="!!busy" @click="delay">{{ $L('延期一天') }}</DooButton>
                <DooButton size="small" type="primary" :disabled="!!busy" @click="startRemind">{{ $L('提醒 TA') }}</DooButton>
            </template>
        </div>
    </div>
</template>
