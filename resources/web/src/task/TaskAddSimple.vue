<script setup lang="ts">
/**
 * 快速添加任务 / 子任务（看板列底部的卡片模式、表格分组末尾的行模式）：点「添加任务」展开输入框，回车创建、Shift+回车换行
 * - 主任务可选优先级，齿轮打开完整的新建任务并带上已填的内容；窄屏点「添加」直接打开完整的新建任务
 * - 负责人默认是自己；addTop 时加到列表最前；鼠标移开且失焦、没填内容时收起
 *
 * <TaskAddSimple :project-id="id" :column-id="column.id" add-top @close="adding = false" />
 * <TaskAddSimple :parent-id="task.id" row-mode />
 */
import {computed, nextTick, onMounted, ref, useTemplateRef, watch} from 'vue'
import {Plus, Settings} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {useColumnStore} from '@/project/columns'
import {runCommand} from '@/shell/commands'
import {useSystemStore} from '@/system/settings'
import type DooInput from '@/ui/DooInput.vue'
import {toast} from '@/ui/toast'
import {useNarrow} from '@/ui/viewport'
import {useUserStore} from '@/user/store'
import {addSubTask, addTask} from './actions'
import {useTaskPriorityStore, type TaskPriority} from './priority'
import {DEFAULT_WORK_TIME, priorityTimes} from './times'
import type {TaskAddPreset} from './types'

const NAME_MAX = 255

const {parentId = 0, projectId = 0, columnId = 0, addTop = false, autoActive = false, rowMode = false, customColumnCount = 0} = defineProps<{
    /** 大于 0 时添加的是这个任务的子任务 */
    parentId?: number
    projectId?: number
    /** 不给时用项目的第一个列表 */
    columnId?: number
    addTop?: boolean
    /** 挂载后直接展开 */
    autoActive?: boolean
    /** 表格里的行模式 */
    rowMode?: boolean
    /** 表格视图额外显示的自定义字段列数（用于对齐竖线） */
    customColumnCount?: number
}>()

const emit = defineEmits<{
    /** 收起 */
    close: []
}>()

const columnStore = useColumnStore()
const priorityStore = useTaskPriorityStore()
const system = useSystemStore()
const userStore = useUserStore()
const narrow = useNarrow()
const input = useTemplateRef<InstanceType<typeof DooInput>>('input')

const name = ref('')
const priority = ref<TaskPriority | null>(null)
const active = ref(false)
const focused = ref(false)
const hovered = ref(false)
const loading = ref(false)

const typeName = computed(() => parentId > 0 ? $L('子任务') : $L('任务'))
const placeholder = computed(() => $L('(*)描述，回车创建', typeName.value))

watch(active, value => {
    if (!value) {
        emit('close')
    }
})

watch([hovered, focused], () => {
    if (!hovered.value && !focused.value && !name.value) {
        active.value = false
    }
})

onMounted(() => {
    if (autoActive) {
        void nextTick(openAdd)
    }
})

function preset(): TaskAddPreset {
    const item = priority.value
    return {
        project_id: projectId,
        column_id: columnId || columnStore.ofProject(projectId)[0]?.id,
        name: name.value,
        owner: [userStore.userId],
        ...item
            ? {
                    times: priorityTimes(Number(item.days) || 0, system.settings.task_default_time ?? DEFAULT_WORK_TIME),
                    p_level: item.priority,
                    p_name: item.name,
                    p_color: item.color,
                }
            : {},
    }
}

function openAdd() {
    priority.value ??= priorityStore.defaultItem ?? null
    if (narrow.value) {
        runCommand('task.add', preset())
        emit('close')
        return
    }
    active.value = true
    void nextTick(() => input.value?.focus())
}

function openFull() {
    runCommand('task.add', preset())
    active.value = false
}

function choosePriority(item: TaskPriority) {
    priority.value = item
    input.value?.focus()
}

function priorityTip(item: TaskPriority) {
    const days = Number(item.days) || 0
    return days > 0 ? `${item.name} (${days}${$L('[day_unit].天')})` : `${item.name} (${$L('无时间限制')})`
}

function onEnter(event: KeyboardEvent) {
    if (!event.shiftKey) {
        event.preventDefault()
        void submit()
    }
}

async function submit() {
    if (!name.value.trim()) {
        toast.warning($L('请输入任务描述'))
        return
    }
    if (loading.value) {
        return
    }
    loading.value = true
    try {
        const {msg} = parentId > 0
            ? await addSubTask(parentId, name.value)
            : await addTask({...preset(), top: addTop ? 1 : 0})
        toast.success(msg)
        name.value = ''
        priority.value = null
        active.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}
</script>

<template>
    <!-- 行模式：与表格任务行同宽，有自定义列时按固定像素列宽对齐 -->
    <div
        v-if="rowMode"
        class="relative flex border-b border-project-table-line bg-surface *:flex *:border-r *:border-project-table-line *:px-3 *:py-2 *:last:border-r-0"
        :class="customColumnCount === 0 && '*:max-w-[12.5%] *:flex-[0_0_12.5%]'"
    >
        <div
            class="min-h-12 flex-col justify-center pl-[34px]!"
            :class="[customColumnCount > 0 ? 'min-w-[360px] flex-1' : 'max-w-1/2! basis-1/2!', active && 'py-[7px]!']"
        >
            <div
                v-if="active"
                class="flex items-start rounded-md border border-border bg-surface transition-colors duration-200 focus-within:border-input-border-focus hover:border-input-border-hover"
                @mouseenter="hovered = true"
                @mouseleave="hovered = false"
            >
                <DooInput
                    ref="input"
                    v-model="name"
                    type="textarea"
                    plain
                    class="flex-1 [&_textarea]:px-[7px] [&_textarea]:py-[5px] [&_textarea]:leading-[21px]"
                    :rows="1"
                    :autosize="{minRows: 1, maxRows: 3}"
                    :maxlength="NAME_MAX"
                    :placeholder="placeholder"
                    enterkeyhint="done"
                    @focus="focused = true"
                    @blur="focused = false"
                    @enter="onEnter"
                />
                <div v-if="parentId === 0" class="mx-1 flex h-[31px] items-center">
                    <ul class="flex items-center gap-1">
                        <li v-for="item in priorityStore.list" :key="item.priority">
                            <DooColorSwatch v-tooltip="priorityTip(item)" :color="item.color" :checked="priority?.name === item.name" class="cursor-pointer text-[17px]" @click="choosePriority(item)" />
                        </li>
                    </ul>
                    <DooIcon :icon="Settings" class="mr-[5px] ml-[7px] cursor-pointer text-[15px]" @click="openFull" />
                </div>
            </div>
            <div v-else class="cursor-pointer opacity-50 transition-opacity duration-300 hover:opacity-100" @click="openAdd">
                <DooIcon :icon="Plus" class="mr-2 text-[16px]" />{{ $L('添加(*)', typeName) }}
            </div>
        </div>
        <div :class="customColumnCount > 0 && 'w-[120px] shrink-0'" />
        <div :class="customColumnCount > 0 && 'w-[120px] shrink-0'" />
        <div :class="customColumnCount > 0 && 'w-[120px] shrink-0'" />
        <div :class="customColumnCount > 0 && 'w-[120px] shrink-0'" />
        <div v-for="idx in customColumnCount" :key="idx" class="w-[140px] shrink-0" />
    </div>

    <!-- 卡片模式 -->
    <div v-else class="p-3" @mouseenter="hovered = true" @mouseleave="hovered = false">
        <template v-if="active">
            <DooInput
                ref="input"
                v-model="name"
                type="textarea"
                :rows="2"
                :autosize="{minRows: 2, maxRows: 3}"
                :maxlength="NAME_MAX"
                :placeholder="placeholder"
                enterkeyhint="done"
                @focus="focused = true"
                @blur="focused = false"
                @enter="onEnter"
            />
            <div class="mt-2.5 -mb-[3px] flex min-h-[22px] items-center">
                <ul class="flex flex-1 items-center gap-[3px]">
                    <li v-for="item in priorityStore.list" :key="item.priority">
                        <DooColorSwatch v-tooltip="priorityTip(item)" :color="item.color" :checked="priority?.name === item.name" class="cursor-pointer text-[22px]" @click="choosePriority(item)" />
                    </li>
                </ul>
                <DooIcon :icon="Settings" class="cursor-pointer text-[16px]" @click="openFull" />
            </div>
        </template>
        <div v-else class="-m-3 cursor-pointer p-3 text-text-3 hover:text-text-2" @click="openAdd">
            <DooIcon :icon="Plus" class="mr-1" />{{ $L('添加(*)', typeName) }}
        </div>
    </div>
</template>
