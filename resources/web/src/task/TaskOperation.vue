<script setup lang="ts">
/**
 * 任务操作菜单（命令 task.operation），主框架里挂一次；列表、看板、详情的状态圆圈都由它弹出
 * - 第一组为状态：有工作流时列出能转到的状态（当前状态打勾），否则为「完成 / 标记未完成」；状态没拉回来时转圈
 * - 主任务：收藏、发送、归档 / 还原归档、移动、复制、删除，再加背景色；子任务：升主任务、删除
 * - 勾完成后任务先留在原位置（completeTemps），失败时撤回；接口要求选结束 / 开始状态（-4005 / -4006）时在原处弹出状态让用户选
 * - actions=false 时只选状态，结果交给 onUpdate（移动 / 复制任务里选目标项目的状态用）
 * - operations=false 时只列状态、照常调接口改（AI 卡片里的任务）
 */
import {computed, nextTick, onScopeDispose, ref, shallowRef, useTemplateRef} from 'vue'
import {Archive, ArrowUp, Circle, CircleCheck, Copy, FolderInput, Forward, LoaderCircle, Star, Trash2} from 'lucide-vue-next'
import {ApiError} from '@/api/client'
import {alertApiError} from '@/api/feedback'
import {checkFavorite, toggleFavorite} from '@/app/favorite'
import {$L} from '@/i18n'
import {shellOpenNative} from '@/shared-webview/shell'
import {registerCommand, runCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import type DooDropdown from '@/ui/DooDropdown.vue'
import type {DropdownOption} from '@/ui/dropdown'
import {openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import {serverNow} from '@/system/server-time'
import {archiveTask, busyTasks, removeTask, updateTask, upgradeSubtask} from './actions'
import {DEFAULT_SWATCH, TASK_COLORS} from './colors'
import {cachedFlow, flowTurns, loadFlow, type FlowItem} from './flows'
import {flowTone} from './flow-tone'
import SendTaskModal from './SendTaskModal.vue'
import {useTaskStore} from './store'
import TaskMove from './TaskMove.vue'
import type {Task, TaskChange, TaskOperationRequest} from './types'

/** 接口要求先选结束状态 / 开始状态 */
const NEED_END_FLOW = -4005
const NEED_START_FLOW = -4006

interface FlowOption extends DropdownOption {
    flow?: FlowItem
    current?: boolean
    loading?: boolean
}

const store = useTaskStore()
const dropdown = useTemplateRef<InstanceType<typeof DooDropdown>>('dropdown')

const request = shallowRef<TaskOperationRequest | null>(null)
const open = ref(false)
const favorited = ref(false)
/** 发送、移动、复制的是哪个任务（菜单换了任务后弹窗仍对着原来的） */
const actionTask = shallowRef<Task | null>(null)
const sendOpen = ref(false)
const moveOpen = ref(false)
const moveType = ref<'move' | 'copy'>('move')

const actions = computed(() => request.value?.actions !== false)
// 只选状态时用调用方给的任务（移动前的草稿），否则用本地最新的
const task = computed<Task | null>(() => {
    const target = request.value?.task
    if (!target) {
        return null
    }
    return actions.value ? store.find(target.id) ?? target : target
})
const flow = computed(() => task.value ? cachedFlow(task.value.id, request.value?.projectId ?? 0) : undefined)

const items = computed<FlowOption[]>(() => {
    const current = task.value
    if (!current) {
        return []
    }
    const list: FlowOption[] = []
    // 只选状态（移动 / 复制到别的项目）时目标工作流的状态都能选
    const turns = actions.value ? flowTurns(flow.value) : flow.value?.items ?? []
    if (!flow.value) {
        list.push({label: '', command: 'loading', loading: true, disabled: true})
    } else if (turns.length > 0) {
        list.push(...turns.map(item => ({label: item.name, command: `turn:${item.id}`, flow: item, current: item.id === current.flow_item_id})))
    } else if (current.complete_at) {
        list.push({label: $L('标记未完成'), icon: CircleCheck, command: 'uncomplete'})
    } else {
        list.push({label: $L('完成'), icon: Circle, command: 'complete'})
    }
    const operations = actions.value && request.value?.operations !== false
    if (current.parent_id > 0) {
        if (operations) {
            list.push(
                {label: $L('升主任务'), icon: ArrowUp, command: 'upgrade', divided: true},
                {label: $L('删除'), icon: Trash2, command: 'remove', danger: true},
            )
        }
        return list
    }
    if (operations) {
        list.push(
            {label: favorited.value ? $L('取消收藏') : $L('收藏'), icon: Star, command: 'favorite', divided: true},
            {label: $L('发送'), icon: Forward, command: 'send'},
            {label: current.archived_at ? $L('还原归档') : $L('归档'), icon: Archive, command: 'archived'},
            {label: $L('移动'), icon: FolderInput, command: 'move'},
            {label: $L('复制'), icon: Copy, command: 'copy'},
            {label: $L('删除'), icon: Trash2, command: 'remove', danger: true},
        )
    }
    if (request.value?.colors !== false) {
        list.push(...TASK_COLORS.map((color, index) => ({
            label: $L(color.name),
            color: color.primary || DEFAULT_SWATCH,
            command: `color:${index}`,
            checked: color.color === (current.color || ''),
            divided: index === 0,
        })))
    }
    return list
})

function warn(error: unknown) {
    console.warn('[task]', error)
}

onScopeDispose(registerCommand('task.operation', next => void show(next)))

async function show(next: TaskOperationRequest) {
    if (open.value && request.value?.target === next.target) {
        open.value = false
        return
    }
    if (open.value) {
        open.value = false
        await nextTick()
    }
    request.value = next
    favorited.value = false
    if (next.actions !== false && next.operations !== false && next.task.parent_id === 0) {
        void checkFavorite('task', next.task.id).then(value => {
            if (request.value === next) {
                favorited.value = value
            }
        })
    }
    loadFlow(next.task.id, next.projectId ?? 0).catch(warn)
    await nextTick()
    dropdown.value?.openAt(next.target)
}

/** 完成的任务先留在原位置 / 不再留 */
function keepCompleted(taskId: number, keep: boolean) {
    if (keep) {
        store.keepCompleted(taskId)
    } else {
        store.releaseCompleted(taskId)
    }
}

/**
 * 改任务：actions=false 时只把改动交给 onUpdate；否则先改本地再调接口，成功提示、失败弹错（要选状态的错误抛给调用方）
 * 返回是否改成功
 */
async function update(target: TaskOperationRequest, current: Task, patch: TaskChange): Promise<boolean> {
    if (busyTasks.has(current.id)) {
        return false
    }
    if (target.actions === false) {
        target.onUpdate?.({...patch, task_id: current.id})
        return false
    }
    const {complete_at: completeAt, ...rest} = patch
    store.save({...rest, id: current.id, ...completeAt === undefined ? {} : {complete_at: completeAt || null}})
    try {
        const result = await updateTask({...patch, task_id: current.id})
        if (!result) {
            return false
        }
        toast.success(result.msg)
        target.onUpdate?.(result.data)
        return true
    } catch (error) {
        if (error instanceof ApiError && (error.ret === NEED_END_FLOW || error.ret === NEED_START_FLOW)) {
            throw error
        }
        alertApiError(error)
        return false
    }
}

/** 改完成状态：留在原位置的处理（keepCompleted 时先留，成功后按结果，失败撤回） */
async function changeDone(target: TaskOperationRequest, current: Task, patch: TaskChange, done: boolean | null) {
    // 重拉任务可能导致原按钮 DOM 重建，提前记下坐标给多状态选择菜单兜底
    const rect = target.target instanceof Element && target.target.isConnected ? target.target.getBoundingClientRect() : null
    const fallbackPoint = rect && (rect.width > 0 || rect.height > 0) ? {x: rect.left + rect.width / 2, y: rect.bottom} : null
    if (done !== null && target.keepCompleted && target.actions !== false) {
        keepCompleted(current.id, done)
    }
    try {
        const ok = await update(target, current, patch)
        if (done !== null && target.actions !== false) {
            keepCompleted(current.id, ok ? done : !done)
        }
    } catch (error) {
        if (done !== null) {
            keepCompleted(current.id, !done)
        }
        if (error instanceof ApiError && Array.isArray((error.data as {flow_items?: unknown})?.flow_items)) {
            chooseFlow(target, current, (error.data as {flow_items: FlowItem[]}).flow_items, error.ret === NEED_END_FLOW, fallbackPoint)
        } else {
            alertApiError(error)
        }
    }
}

/** 有多个结束 / 开始状态时让用户选一个，连同完成状态一起改 */
function chooseFlow(
    target: TaskOperationRequest,
    current: Task,
    flowItems: FlowItem[],
    complete: boolean,
    fallbackPoint?: {x: number, y: number} | null,
) {
    const anchor = target.target instanceof Element && !target.target.isConnected && fallbackPoint
        ? fallbackPoint
        : target.target
    openMenu({
        target: anchor,
        items: flowItems.map(item => ({label: item.name, command: item.id})),
        onSelect: ({command}) => {
            const item = flowItems.find(flowItem => flowItem.id === command)
            if (item) {
                void changeDone(target, current, {
                    flow_item_id: item.id,
                    flow_item_status: item.status,
                    flow_item_name: item.name,
                    complete_at: complete ? serverNow().format('YYYY-MM-DD HH:mm:ss') : false,
                }, null)
            }
        },
    })
}

function turn(target: TaskOperationRequest, current: Task, id: number) {
    if (id === current.flow_item_id) {
        return
    }
    const items = flow.value?.items ?? []
    const from = items.find(item => item.id === flow.value?.flow_item_id)
    const to = items.find(item => item.id === id)
    if (!to) {
        return
    }
    const done = from?.status !== 'end' && to.status === 'end' ? true : from?.status === 'end' && to.status !== 'end' ? false : null
    void changeDone(target, current, {flow_item_id: id, flow_item_status: to.status, flow_item_name: to.name}, done)
}

function confirmLeave(current: Task, type: 'archived' | 'remove') {
    const sub = current.parent_id > 0
    if (type === 'remove') {
        void dialog.confirm({
            title: sub ? $L('删除子任务') : $L('删除任务'),
            content: sub ? $L('你确定要删除子任务【(*)】吗？', current.name) : $L('你确定要删除任务【(*)】吗？', current.name),
            okType: 'danger',
            onOk: () => removeTask(current.id),
        })
        return
    }
    const recovery = !!current.archived_at
    void dialog.confirm({
        title: recovery ? $L('还原归档任务') : $L('归档任务'),
        content: recovery ? $L('你确定要还原归档任务【(*)】吗？', current.name) : $L('你确定要归档任务【(*)】吗？', current.name),
        okType: recovery ? 'primary' : 'warning',
        onOk: () => archiveTask(current.id, recovery),
    })
}

function confirmUpgrade(current: Task) {
    void dialog.confirm({
        title: $L('升级为主任务'),
        content: $L('你确定要将子任务【(*)】升级为主任务吗？', current.name),
        onOk: async () => {
            const {id, msg} = await upgradeSubtask(current.id)
            runCommand('task.open', id)
            return msg
        },
    })
}

function onCommand(command: DropdownOption['command']) {
    const target = request.value
    const current = task.value
    if (!target || !current || typeof command !== 'string') {
        return
    }
    if (command.startsWith('turn:')) {
        turn(target, current, Number(command.slice(5)))
        return
    }
    if (command.startsWith('color:')) {
        const color = TASK_COLORS[Number(command.slice(6))]
        if (color && color.color !== (current.color || '')) {
            void update(target, current, {color: color.color}).catch(alertApiError)
        }
        return
    }
    switch (command) {
        case 'complete':
            if (!current.complete_at) {
                void changeDone(target, current, {complete_at: serverNow().format('YYYY-MM-DD HH:mm:ss')}, true)
            }
            break
        case 'uncomplete':
            if (current.complete_at) {
                void changeDone(target, current, {complete_at: false}, false)
            }
            break
        case 'favorite':
            void toggleFavorite('task', current.id)
            break
        case 'send':
            // App 竖屏用原生弹窗
            if (shellOpenNative('taskSend', {taskId: current.id})) {
                break
            }
            actionTask.value = current
            sendOpen.value = true
            break
        case 'move':
        case 'copy':
            if (shellOpenNative('taskMove', {taskId: current.id, copy: command === 'copy' ? 1 : 0})) {
                break
            }
            actionTask.value = current
            moveType.value = command
            moveOpen.value = true
            break
        case 'archived':
        case 'remove':
            confirmLeave(current, command)
            break
        case 'upgrade':
            confirmUpgrade(current)
            break
    }
}
</script>

<template>
    <DooDropdown
        ref="dropdown"
        v-model:open="open"
        trigger="manual"
        :placement="request?.placement ?? 'bottom'"
        :items="items"
        :max-height="320"
        size="small"
        @command="onCommand"
    >
        <template #item="{item}">
            <div v-if="(item as FlowOption).loading" class="flex flex-1 justify-center">
                <DooIcon :icon="LoaderCircle" class="animate-spin text-[18px] text-text-3" />
            </div>
            <template v-else-if="(item as FlowOption).flow">
                <DooIcon
                    :icon="(item as FlowOption).current ? CircleCheck : Circle"
                    class="text-[16px] touch:-mx-0.5 touch:text-[22px]"
                    :class="(item as FlowOption).current ? 'text-primary' : 'text-text-4'"
                />
                <span
                    class="h-[22px] rounded-sm px-1.5 text-[12px] leading-[22px] whitespace-nowrap touch:h-7 touch:rounded touch:px-2 touch:text-[15px] touch:leading-7"
                    :class="flowTone((item as FlowOption).flow!.status, (item as FlowOption).flow!.color) ? 'bg-[color-mix(in_srgb,var(--flow-tone)_10%,transparent)] text-(--flow-tone)' : 'bg-fill text-text-2'"
                    :style="{'--flow-tone': flowTone((item as FlowOption).flow!.status, (item as FlowOption).flow!.color)}"
                >{{ item.label }}</span>
            </template>
            <template v-else-if="item.command === 'favorite'">
                <!-- 同旧版星标始终实心，收藏后转为黄色；触屏缩到 18 显得与其他 20 的图标一样大，左右各补 1 让文字与其他行对齐 -->
                <DooIcon :icon="Star" fill class="text-[16px] touch:mx-px touch:text-[18px]" :class="favorited ? 'text-warning' : 'text-text-4'" />
                <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
            </template>
        </template>
    </DooDropdown>
    <SendTaskModal v-if="actionTask" v-model:open="sendOpen" :task-id="actionTask.id" />
    <TaskMove v-if="actionTask" v-model:open="moveOpen" :task="actionTask" :type="moveType" />
</template>
