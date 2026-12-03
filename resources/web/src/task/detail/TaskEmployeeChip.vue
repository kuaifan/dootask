<script setup lang="ts">
/**
 * 「AI 员工」一栏里交给的员工：头像、名字、状态标记；负责人或指派人点它弹出审阅菜单
 * - 待审阅：通过、再改改（写意见）；没做成：重试；任何时候：收回
 */
import {computed} from 'vue'
import {Check, PencilLine, RotateCcw, Undo2} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {dialog} from '@/ui/dialog'
import type {DropdownOption} from '@/ui/dropdown'
import {openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import UserAvatar from '@/user/UserAvatar.vue'
import {useUserStore} from '@/user/store'
import type {TaskAssignment, TaskEmployee, TaskEmployeeStatus} from './ai-employee'

const {assignment, employee, owners} = defineProps<{
    assignment: TaskAssignment
    employee: TaskEmployee
    /** 任务负责人 */
    owners: number[]
}>()

const user = useUserStore()

const STATUS: Record<TaskEmployeeStatus, {type: 'primary' | 'success' | 'warning' | 'danger', label: string}> = {
    working: {type: 'primary', label: $L('AI 干活中')},
    review: {type: 'success', label: $L('AI 已完成，待审阅')},
    help: {type: 'warning', label: $L('AI 需要帮助')},
    failed: {type: 'danger', label: $L('没做成')},
}

const status = computed(() => STATUS[assignment.status])
const reviewer = computed(() => assignment.userid === user.userId || owners.includes(user.userId))

function openActions(event: MouseEvent) {
    if (!reviewer.value) {
        return
    }
    const items: DropdownOption[] = []
    if (assignment.status === 'review') {
        items.push({label: $L('通过'), icon: Check, command: 'approve'}, {label: $L('再改改'), icon: PencilLine, command: 'revise'})
    }
    if (assignment.status === 'failed') {
        items.push({label: $L('重试'), icon: RotateCcw, command: 'retry'})
    }
    items.push({label: $L('收回'), icon: Undo2, command: 'cancel', danger: true, divided: items.length > 0})
    openMenu({
        target: event.currentTarget as Element,
        items,
        onSelect: ({command}) => run(command as string),
    })
}

async function act(job: () => Promise<string>) {
    try {
        toast.success(await job())
    } catch (error) {
        alertApiError(error)
    }
}

function run(command: string) {
    const name = assignment.employee.name
    switch (command) {
        case 'approve':
            void act(() => employee.review('approve'))
            break
        case 'retry':
            void act(() => employee.review('retry'))
            break
        case 'revise':
            void dialog.input({
                title: $L('再改改'),
                placeholder: $L('写下要改的地方，(*)会按意见重做一版', name),
                multiline: true,
                maxlength: 2000,
                autofocus: true,
                onOk: value => value.trim() ? employee.review('revise', value) : $L('请写下要改的地方'),
            })
            break
        case 'cancel':
            void dialog.confirm({
                okType: 'danger',
                title: $L('收回'),
                content: $L('收回后(*)会停止干活并退出讨论区，确定收回吗？', name),
                onOk: () => employee.cancel(),
            })
            break
    }
}
</script>

<template>
    <span
        class="inline-flex max-w-full min-w-0 items-center gap-1.5"
        :class="reviewer && 'cursor-pointer'"
        @click="openActions"
    >
        <UserAvatar :userid="assignment.employee.userid" :size="28" />
        <span class="truncate text-text leading-7">{{ assignment.employee.name }}</span>
        <DooTag :type="status.type" size="small" class="shrink-0">{{ status.label }}</DooTag>
        <span v-if="assignment.status === 'failed' && assignment.error" class="truncate text-text-3">{{ assignment.error }}</span>
    </span>
</template>
