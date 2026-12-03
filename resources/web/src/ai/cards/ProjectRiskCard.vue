<script setup lang="ts">
/**
 * 风险卡（项目职责「风险巡检」）：项目群里的一个风险任务，项目成员都能处理，处理后显示是谁处理的
 * - 逾期：「提醒负责人」「延期一天」；没负责人：「指派给我」；长期没更新：「问一句」
 * - 提醒 / 问一句展开可改的文字，确认后以点击者的名义发到任务讨论区（@负责人），再 submit('risk_remind')
 * - 延期一天、指派给我走改任务接口（按点击者的权限校验），再回报卡片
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
import {dialog} from '@/ui/dialog'
import {toast} from '@/ui/toast'
import UserName from '@/user/UserName.vue'
import {useUserStore} from '@/user/store'
import {loadPostpone, loadUnowned, postRemind, taskDialogId} from './followup'
import type {CardState, ProjectRiskData} from './types'

const {data, state, canAct, submit, beforeNavigate} = defineProps<{
    data: ProjectRiskData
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
        await submit('risk_remind', {msg_id: await postRemind(taskId.value, content, owners.value)})
        editing.value = false
        toast.success($L('已发送'))
    })
}

function delay() {
    void act('delay', async () => {
        const {task, times} = await loadPostpone(taskId.value)
        if (!times || !await updateTask({task_id: task.id, times})) {
            return
        }
        await submit('risk_delay')
        toast.success($L('已延期到 (*)', times[1].slice(0, 16)))
    })
}

function claim() {
    void act('claim', async () => {
        const task = await loadUnowned(taskId.value)
        if (!task) {
            void dialog.error($L('任务已被领取'))
            return
        }
        if (!await updateTask({task_id: task.id, owner: [useUserStore().userId]})) {
            return
        }
        await submit('risk_claim')
        toast.success($L('已指派给你'))
    })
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
        <div class="mt-1 truncate text-xs text-text-3">
            <span v-if="data.kind === 'overdue'" class="text-danger">{{ $L('已逾期，截止 (*)', data.end_at ?? '') }}</span>
            <span v-else-if="data.kind === 'unowned'" class="text-warning-text">{{ $L('还没有负责人') }}</span>
            <span v-else>{{ $L('长期没有更新') }}</span>
            <span v-if="owners.length"> · {{ $L('负责人') }}：{{ owners.map(owner => owner.nickname).join(', ') }}</span>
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
            <template v-if="status">
                <DooIcon :icon="CircleCheck" solid class="text-success" />
                <span class="min-w-0 truncate text-xs text-text-3">
                    <UserName v-if="state?.by" :userid="state.by" />
                    {{ status === 'reminded' ? (data.kind === 'idle' ? $L('问过了') : $L('提醒了负责人'))
                        : status === 'delayed' ? $L('延期到 (*)', state?.end_at ?? '')
                            : status === 'claimed' ? $L('认领了这个任务') : '' }}
                </span>
                <DooButton v-if="status === 'reminded'" size="small" :loading="busy === 'locate'" @click="locateRemind">{{ $L('查看') }}</DooButton>
            </template>
            <template v-else-if="canAct">
                <template v-if="data.kind === 'overdue'">
                    <DooButton size="small" :loading="busy === 'delay'" :disabled="!!busy" @click="delay">{{ $L('延期一天') }}</DooButton>
                    <DooButton size="small" type="primary" :disabled="!!busy" @click="startRemind">{{ $L('提醒负责人') }}</DooButton>
                </template>
                <DooButton v-else-if="data.kind === 'unowned'" size="small" type="primary" :loading="busy === 'claim'" :disabled="!!busy" @click="claim">{{ $L('指派给我') }}</DooButton>
                <DooButton v-else size="small" type="primary" :disabled="!!busy" @click="startRemind">{{ $L('问一句') }}</DooButton>
            </template>
        </div>
    </div>
</template>
