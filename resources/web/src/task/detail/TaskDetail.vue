<script setup lang="ts">
/**
 * 任务详情（主任务）：顶栏、提示条（负责人视角只读 / 项目已删除或归档 / 待领取）、标题、描述、字段、「添加」菜单，
 * 右侧（竖屏在下方）讨论 / 动态 / 流转
 * - 字段没有值时不显示，从「添加」菜单加出来（加出来后直接弹出选择）
 * - 标题、描述、子任务名、正在输入的新子任务失焦即保存；checkUpdate(save) 检查有没有没保存的（Ctrl+S、关闭前）
 * - sticky：窄屏任务页里，顶栏和讨论栏的切换栏滚动时吸顶，更多菜单在页面标题栏
 * - stickyHead：只有顶栏吸顶，保留右侧按钮（窄屏任务独立窗口，没有页面标题栏）
 * - modal：在任务弹窗里，右上角让出弹窗的关闭键（有右侧讨论栏时由讨论栏的切换栏让，没有时由顶栏让）；还没有讨论、没展开过时没有右侧讨论栏
 * - pauseBlurSave(paused)：暂停失焦保存（独立页问「放弃修改」时用，见 edit.ts）
 */
import {computed, h, nextTick, provide, ref, useTemplateRef, watch} from 'vue'
import {
    ArrowUpWideNarrow, Bot, CircleCheckBig, Clock, Eye, ChevronDown, Hash, ListTree, LoaderCircle, Paperclip, Plus, Repeat, Tag, UserRound, Users,
} from 'lucide-vue-next'
import type {Component} from 'vue'
import {alertApiError} from '@/api/feedback'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {isFieldValueEmpty, taskFieldValue} from '@/project/fields/format'
import {resolveFieldIcon} from '@/project/fields/icons'
import {useProjectFieldStore} from '@/project/fields/store'
import {useSystemStore} from '@/system/settings'
import {dialog} from '@/ui/dialog'
import type DooInput from '@/ui/DooInput.vue'
import {openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import type {SelectKey} from '@/user/select/items'
import UserAvatar from '@/user/UserAvatar.vue'
import UserSelect from '@/user/select/UserSelect.vue'
import {useUserStore} from '@/user/store'
import {dayjs} from '@/utils/dayjs'
import {chooseFiles} from '@/utils/upload'
import {addSubTask, removeTask, updateTask} from '../actions'
import {useCountdown, useSecondClock} from '../countdown'
import {useTaskDetailStore} from '../detail'
import {sameContent} from '@/editor/content'
import TaskContentHistory from '../editor/TaskContentHistory.vue'
import TaskEditor from '../editor/TaskEditor.vue'
import {useTaskPriorityStore} from '../priority'
import {useTaskStore} from '../store'
import TaskExistTips from '../TaskExistTips.vue'
import TaskPriorityTag from '../TaskPriorityTag.vue'
import {timeShortcuts, TIME_FORMAT} from '../times'
import type {Task} from '../types'
import {BLUR_SAVE_PAUSED, fullRangeText, hasLoop, loopDays, LOOPS} from './edit'
import RelatedTasks from './RelatedTasks.vue'
import SubtaskRow from './SubtaskRow.vue'
import TaskDelayModal from './TaskDelayModal.vue'
import TaskCustomFields from './TaskCustomFields.vue'
import {hasDiscussionColumn} from './discussion'
import TaskDialogColumn, {type TaskNav} from './TaskDialogColumn.vue'
import TaskFiles from './TaskFiles.vue'
import TaskHead from './TaskHead.vue'
import TaskReceive from './TaskReceive.vue'
import TaskTagField from './TaskTagField.vue'
import {pickedTimes, provideExistCheck, useTimesEdit, type ExistCheck} from './times-edit'
import {useTaskEmployee} from './ai-employee'
import TaskEmployeeChip from './TaskEmployeeChip.vue'

type AddCommand = 'tag' | 'priority' | 'owner' | 'assist' | 'employee' | 'visible' | 'times' | 'loop' | 'file' | 'subtask'

const {task, sticky = false, stickyHead = false, modal = false} = defineProps<{
    task: Task
    sticky?: boolean
    stickyHead?: boolean
    /** 在任务弹窗里（右上角有关闭键） */
    modal?: boolean
}>()

const nav = defineModel<TaskNav>('nav', {default: 'dialog'})

const emit = defineEmits<{
    /** 点了独立窗口（客户端） */
    openWindow: []
}>()

const system = useSystemStore()
const user = useUserStore()
const taskStore = useTaskStore()
const detailStore = useTaskDetailStore()
const priorityStore = useTaskPriorityStore()
const fieldStore = useProjectFieldStore()
const touch = useTouch()
const countdown = useCountdown()
const now = useSecondClock()
const existCheck: ExistCheck = options => existTips.value?.check(options) ?? Promise.resolve(true)
provideExistCheck(existCheck)
const editTimes = useTimesEdit(existCheck)

const existTips = useTemplateRef<InstanceType<typeof TaskExistTips>>('existTips')
const customFieldsRef = useTemplateRef<InstanceType<typeof TaskCustomFields>>('customFieldsRef')
const delayModal = useTemplateRef<InstanceType<typeof TaskDelayModal>>('delayModal')
const receiveBar = useTemplateRef<InstanceType<typeof TaskReceive>>('receiveBar')
const tagField = useTemplateRef<InstanceType<typeof TaskTagField>>('tagField')
const ownerSelect = useTemplateRef<InstanceType<typeof UserSelect>>('ownerSelect')
const assistSelect = useTemplateRef<InstanceType<typeof UserSelect>>('assistSelect')
const appointorSelect = useTemplateRef<InstanceType<typeof UserSelect>>('appointorSelect')
const nameInput = useTemplateRef<InstanceType<typeof DooInput>>('nameInput')
const editor = useTemplateRef<InstanceType<typeof TaskEditor>>('editor')
const subInput = useTemplateRef<InstanceType<typeof DooInput>>('subInput')
const priorityText = useTemplateRef<HTMLElement>('priorityText')
const visibilityText = useTemplateRef<HTMLElement>('visibilityText')
const loopText = useTemplateRef<HTMLElement>('loopText')
const dialogColumn = useTemplateRef<InstanceType<typeof TaskDialogColumn>>('dialogColumn')
const subRows = ref<Array<InstanceType<typeof SubtaskRow>>>([])

const blurPaused = ref(false)
provide(BLUR_SAVE_PAUSED, blurPaused)

const readonly = computed(() => !!task['department_readonly'])
const projectInvalid = computed(() => Number(task['project_deleted']) === 1 || Number(task['project_archived']) === 1)
/** 横屏有右侧讨论栏：详情和讨论栏左右各自滚动 */
const embedded = computed(() => hasDiscussionColumn(task, modal))

const owners = computed(() => (task.task_user ?? []).filter(item => item.owner === 1).sort((a, b) => (a.id ?? 0) - (b.id ?? 0)).map(item => item.userid))
const assists = computed(() => (task.task_user ?? []).filter(item => item.owner === 0).sort((a, b) => (a.id ?? 0) - (b.id ?? 0)).map(item => item.userid))
const tags = computed(() => task.task_tag ?? [])
const files = computed(() => detailStore.taskFiles(task.id))
const subtasks = computed(() => taskStore.tasks.filter(item => item.parent_id === task.id).sort((a, b) => a.id - b.id))
const relatedCount = ref(0)
const employee = useTaskEmployee(() => task.id)
const assignment = employee.assignment

// —— 加出来的字段（还没有值也显示），换任务时收起 ——
const force = ref(new Set<AddCommand>())
const revealedFieldIds = ref(new Set<number>())
watch(() => task.id, () => {
    force.value = new Set()
    revealedFieldIds.value = new Set()
    relatedCount.value = 0
    subName.value = ''
    subOpen.value = false
})

function shown(command: AddCommand, has: boolean) {
    return has || force.value.has(command)
}

// —— 标题 ——
const name = ref(task.name)
watch(() => task.name, value => (name.value = value))

function nameChanged() {
    return !!name.value.trim() && name.value !== task.name
}

async function saveName() {
    if (readonly.value) {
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

function onNameBlur() {
    if (!blurPaused.value) {
        void saveName()
    }
}

function onNameEnter(event: KeyboardEvent) {
    if (!event.shiftKey) {
        event.preventDefault()
        void saveName()
    }
}

// —— 描述 ——
const savedContent = computed(() => detailStore.content(task.id)?.content ?? '')
const content = ref(savedContent.value)
const historyOpen = ref(false)
watch(savedContent, value => (content.value = value))

function contentChanged() {
    return !sameContent(content.value, savedContent.value)
}

async function saveContent(value: string) {
    try {
        const result = await updateTask({task_id: task.id, content: value})
        if (result) {
            toast.success(result.msg)
            detailStore.saveContent({task_id: task.id, content: value})
        }
    } catch (error) {
        alertApiError(error)
    }
}

function onContentSave(force: boolean) {
    if (readonly.value || !contentChanged() || (blurPaused.value && !force)) {
        return
    }
    const value = content.value
    if (!touch.value || force) {
        void saveContent(value)
        return
    }
    void dialog.confirm({
        content: $L('是否保存编辑内容？'),
        onOk: () => saveContent(value),
        onCancel: () => (content.value = savedContent.value),
    })
}

// —— 优先级 ——
function openPriority(target: Element | null) {
    if (readonly.value || !target) {
        return
    }
    openMenu({
        target,
        items: priorityStore.list.map(item => ({label: item.name, color: item.color, command: item.priority, checked: item.name === task.p_name})),
        onSelect: ({command}) => {
            const item = priorityStore.list.find(row => row.priority === command)
            if (item) {
                void save({p_level: item.priority, p_name: item.name, p_color: item.color})
            }
        },
    })
}

async function save(data: Record<string, unknown>) {
    try {
        const result = await updateTask({task_id: task.id, ...data})
        if (result) {
            toast.success(result.msg)
        }
        return !!result
    } catch (error) {
        alertApiError(error)
        return false
    }
}

// —— 负责人 / 协助人员 ——
async function onOwner(keys: SelectKey[]) {
    const userids = keys.map(Number)
    if (userids.join() === owners.value.join()) {
        return
    }
    if (!await save({owner: userids.length > 0 ? userids : ''})) {
        return false
    }
    taskStore.loadOne(task.id, {archived: 'all'}).catch(() => {})
}

const assistDisabled = computed(() => owners.value.filter(id => id !== user.userId))

async function onAssist(keys: SelectKey[]) {
    const userids = keys.map(Number)
    if (userids.join() === assists.value.join()) {
        return
    }
    if (owners.value.includes(user.userId) && userids.includes(user.userId)) {
        const ok = await dialog.confirm({content: $L('你当前是负责人，确定要转为协助人员吗？')})
        if (!ok) {
            return false
        }
    }
    if (!await save({assist: userids.length > 0 ? userids : false})) {
        return false
    }
    taskStore.loadOne(task.id, {archived: 'all'}).catch(() => {})
}

// —— 可见性：1 项目人员、2 任务人员、3 指定成员 ——
const visibility = ref(task.visibility ?? 1)
const appointor = ref<SelectKey[]>([])
let lastVisibility = 1
watch(() => [task.visibility, task['visibility_appointor']] as const, ([value, list]) => {
    visibility.value = value ?? 1
    appointor.value = Array.isArray(list) ? list.filter(Boolean) as SelectKey[] : []
}, {immediate: true})

function openVisibility(target: Element | null) {
    if (readonly.value || !target) {
        return
    }
    openMenu({
        target,
        items: [
            {label: $L('项目人员'), command: 1, checked: visibility.value === 1},
            {label: $L('任务人员'), command: 2, checked: visibility.value === 2},
            {label: $L('指定成员'), command: 3, checked: visibility.value === 3},
        ],
        onSelect: ({command}) => {
            if (command === visibility.value) {
                return
            }
            if (command === 3) {
                lastVisibility = visibility.value
                visibility.value = 3
                void nextTick(() => appointorSelect.value?.open())
            } else {
                visibility.value = Number(command)
                void save({visibility: visibility.value, visibility_appointor: []})
            }
        },
    })
}

async function onAppointor(keys: SelectKey[]) {
    if (keys.length === 0) {
        const value = lastVisibility < 3 ? lastVisibility : 1
        visibility.value = value
        if (task.visibility !== value) {
            void save({visibility: value, visibility_appointor: []})
        }
        return
    }
    if (!await save({visibility: 3, visibility_appointor: keys})) {
        return false
    }
}

function onAppointorClosed() {
    if (appointor.value.length === 0 && visibility.value === 3) {
        visibility.value = task.visibility === 3 ? 1 : (task.visibility ?? 1)
    }
}

const visibleShown = computed(() => (task.visibility ?? 1) > 1 || visibility.value > 1 || force.value.has('visible') || system.settings.task_visible === 'open')

// —— 截止时间 ——
const timeOpen = ref(false)
const timeValue = ref<string[]>([])
watch(timeOpen, open => {
    if (open) {
        timeValue.value = task.start_at && task.end_at ? [task.start_at, task.end_at] : []
    }
})

const timeText = computed(() => task.start_at && task.end_at ? fullRangeText(task.start_at, task.end_at) : '--')
const within24Hours = computed(() => !!task.end_at && dayjs(task.end_at).unix() - now.value.unix() < 86400)
const countdownType = computed(() => task.overdue ? 'danger' : task.today ? 'warning' : 'info')

function onTimeClick(event: MouseEvent) {
    if (readonly.value) {
        return
    }
    if (!task.end_at) {
        timeOpen.value = true
        return
    }
    timeOpen.value = false
    openMenu({
        target: event.currentTarget as Element,
        items: [
            {label: $L('任务延期'), command: 'delay'},
            {label: $L('修改时间'), command: 'edit'},
            {label: $L('清除时间'), command: 'clear'},
        ],
        onSelect: ({command}) => {
            if (command === 'delay') {
                delayModal.value?.open(task)
            } else if (command === 'edit') {
                timeOpen.value = true
            } else {
                void editTimes(task, [])
            }
        },
    })
}

// —— 重复周期 ——
const loopLabel = computed(() => {
    const item = LOOPS.find(row => row.key === task.loop)
    if (item) {
        return $L(item.label)
    }
    const days = loopDays(task.loop)
    return days > 0 ? $L('每(*)天', days) : $L('从不')
})

function openLoop(target: Element | null) {
    if (readonly.value || !target) {
        return
    }
    openMenu({
        target,
        items: LOOPS.map(item => ({label: $L(item.label), command: item.key})),
        onSelect: ({command}) => {
            const loop = String(command)
            if (loop === 'custom') {
                customLoop()
                return
            }
            if (!hasLoop(task.loop) && hasLoop(loop) && subtasks.value.length > 0) {
                void dialog.confirm({
                    content: $L('周期任务的子任务时间将被重置，是否继续？'),
                    onOk: () => void save({loop}),
                })
                return
            }
            void save({loop})
        },
    })
}

function customLoop() {
    const days = loopDays(task.loop)
    void dialog.input({
        title: $L('重复周期（天）'),
        value: String(days || 1),
        maxlength: 3,
        numeric: true,
        onOk: value => {
            const loop = /^\d+$/.test(value.trim()) ? Number(value) : 0
            if (loop < 1) {
                return $L('请输入1-999之间的整数')
            }
            void save({loop})
        },
    })
}

// —— 附件（发到任务会话里） ——
async function pickFiles() {
    dialogColumn.value?.sendFiles(await chooseFiles({multiple: true}))
}

// —— 子任务 ——
const subOpen = ref(false)
const subName = ref('')
const subLoading = ref(false)

function openSubInput() {
    subOpen.value = true
    void nextTick(() => subInput.value?.focus())
}

function onSubBlur() {
    if (!subName.value) {
        subOpen.value = false
    }
}

async function addSub() {
    if (subLoading.value) {
        return
    }
    if (!subName.value.trim()) {
        toast.error($L('任务描述不能为空'))
        return
    }
    subLoading.value = true
    try {
        const {msg} = await addSubTask(task.id, subName.value)
        toast.success(msg)
        subName.value = ''
    } catch (error) {
        alertApiError(error)
    } finally {
        subLoading.value = false
    }
}

// —— 「添加」菜单 ——
const ADD_ITEMS: Array<{command: AddCommand, icon: Component, label: string}> = [
    {command: 'tag', icon: Tag, label: '标签'},
    {command: 'priority', icon: ArrowUpWideNarrow, label: '优先级'},
    {command: 'owner', icon: UserRound, label: '负责人'},
    {command: 'assist', icon: Users, label: '协助人员'},
    {command: 'employee', icon: Bot, label: '交给 AI 员工'},
    {command: 'visible', icon: Eye, label: '可见性'},
    {command: 'times', icon: Clock, label: '截止时间'},
    {command: 'loop', icon: Repeat, label: '重复周期'},
    {command: 'file', icon: Paperclip, label: '附件'},
    {command: 'subtask', icon: ListTree, label: '子任务'},
]

const addItems = computed(() => {
    if (readonly.value) {
        return []
    }
    const filled: Record<AddCommand, boolean> = {
        tag: tags.value.length > 0,
        priority: !!task.p_name,
        owner: owners.value.length > 0,
        assist: assists.value.length > 0,
        employee: !employee.assignable.value,
        visible: visibleShown.value,
        times: !!task.end_at,
        loop: hasLoop(task.loop),
        file: files.value.length > 0,
        subtask: subtasks.value.length > 0,
    }
    return ADD_ITEMS.filter(item => !filled[item.command])
})

/** 未填的选填自定义字段：合并进底部「+ 添加」菜单（与 App 端一致） */
const addCustomFields = computed(() => {
    if (readonly.value || task.parent_id) {
        return []
    }
    return fieldStore.fieldsOf(task.project_id).filter(field => (
        field.enabled
        && !field.is_required
        && !revealedFieldIds.value.has(field.id)
        && isFieldValueEmpty(field, taskFieldValue(task, field.id))
    ))
})

const addLabels = computed(() => [
    ...addItems.value.map(item => $L(item.label)),
    ...addCustomFields.value.map(field => field.name),
])

let addTarget: Element | null = null

function openAdd(event: MouseEvent) {
    addTarget = event.currentTarget as Element
    const builtIn = addItems.value.map(item => ({label: $L(item.label), icon: item.icon, command: item.command as string}))
    const custom = addCustomFields.value.map((field, index) => ({
        label: field.name,
        icon: resolveFieldIcon(field),
        command: `cf:${field.id}`,
        divided: index === 0 && builtIn.length > 0,
    }))
    openMenu({
        target: event.currentTarget as Element,
        items: [...builtIn, ...custom],
        onSelect: ({command}) => {
            const key = String(command)
            if (key.startsWith('cf:')) {
                void runAddCustomField(Number(key.slice(3)))
                return
            }
            void runAdd(key as AddCommand)
        },
    })
}

async function runAddCustomField(fieldId: number) {
    revealedFieldIds.value = new Set([...revealedFieldIds.value, fieldId])
    await nextTick()
    customFieldsRef.value?.openField(fieldId)
}

async function runAdd(command: AddCommand) {
    if (command === 'file') {
        void pickFiles()
        return
    }
    if (command === 'employee') {
        openEmployees()
        return
    }
    force.value = new Set([...force.value, command])
    await nextTick()
    switch (command) {
        case 'tag':
            tagField.value?.open()
            break
        case 'priority':
            openPriority(priorityText.value)
            break
        case 'owner':
            ownerSelect.value?.open()
            break
        case 'assist':
            assistSelect.value?.open()
            break
        case 'visible':
            openVisibility(visibilityText.value)
            break
        case 'times':
            timeOpen.value = true
            break
        case 'loop':
            openLoop(loopText.value)
            break
        case 'subtask':
            openSubInput()
            break
    }
}

/** 选一个员工把任务交给它 */
function openEmployees() {
    if (!addTarget) {
        return
    }
    openMenu({
        target: addTarget,
        items: employee.options.value.map(item => ({
            label: item.name,
            avatar: () => h(UserAvatar, {userid: item.userid, size: 20, dot: false}),
            command: item.userid,
        })),
        onSelect: ({command}) => void assignEmployee(Number(command)),
    })
}

async function assignEmployee(userid: number) {
    try {
        toast.success(await employee.assign(userid))
    } catch (error) {
        alertApiError(error)
    }
}

// —— 项目已删除 / 归档 ——
const removing = ref(false)

function removeInvalid() {
    void dialog.confirm({
        okType: 'danger',
        title: $L('删除任务'),
        content: $L('你确定要删除任务【(*)】吗？', task.name),
        onOk: async () => {
            removing.value = true
            try {
                toast.success(await removeTask(task.id))
            } finally {
                removing.value = false
            }
        },
    })
}

/** 有没有没保存的修改；save 时顺便保存，否则把焦点移到第一个没保存的地方 */
function checkUpdate(save: boolean): boolean {
    if (readonly.value) {
        return false
    }
    let modified = false
    const check = (changed: boolean, run: () => void, focus: () => void) => {
        if (!changed || (modified && !save)) {
            return
        }
        if (save) {
            run()
        } else {
            focus()
        }
        modified = true
    }
    check(nameChanged(), () => void saveName(), () => nameInput.value?.focus())
    check(contentChanged(), () => void saveContent(content.value), () => editor.value?.focus())
    check(subOpen.value && !!subName.value, () => void addSub(), () => subInput.value?.focus())
    subRows.value.forEach(row => {
        if (row?.checkUpdate(save)) {
            modified = true
        }
    })
    return modified
}

defineExpose({
    checkUpdate,
    openReceive: () => receiveBar.value?.open(),
    pauseBlurSave: (paused: boolean) => (blurPaused.value = paused),
})

const labelClass = 'flex h-8 leading-8 items-center gap-1 whitespace-nowrap text-text-4 [&_svg]:text-[16px]'
const contentClass = 'ml-3 flex min-h-8 leading-8 min-w-0 flex-wrap items-center'
/** 子任务、关联任务：竖屏时另起一行占满宽度 */
const stackClass = computed(() => ['flex min-h-8 min-w-0 flex-col', windowState.portrait ? 'col-span-2' : 'ml-3'])
</script>

<template>
    <div class="relative flex min-h-[120px]" :class="embedded ? 'flex-row' : 'flex-col'">
        <!-- 只有顶栏吸顶时拆掉这层，顶栏直接排在最外层，滚到下方讨论区也一直吸顶 -->
        <div :class="stickyHead ? 'contents' : 'relative z-1 flex min-w-0 flex-1 flex-col'">
            <!-- 隐藏了系统标题栏的独立窗口：顶栏让出系统按钮（有右栏时右边的由右栏切换栏让），空白处拖动窗口 -->
            <TaskHead
                :task
                :readonly
                :sticky="sticky || stickyHead"
                :page-menu="sticky"
                :modal="modal && !embedded"
                class="titlebar-drag pl-(--titlebar-left)"
                :class="!embedded && !sticky && 'pr-(--titlebar-right)'"
                @open-window="emit('openWindow')"
            />
            <DooIcon
                v-if="task.complete_at"
                :icon="CircleCheckBig"
                class="pointer-events-none absolute top-[9px] right-[13%] z-2 text-[72px] text-success-text opacity-20"
            />
            <div class="-mr-[5px] px-[5px]" :class="embedded && ['min-h-0 flex-1 overflow-y-auto', !modal && 'pb-4']">
                <DooAlert v-if="readonly" type="info" show-icon class="mt-[18px]">
                    {{ $L('当前为负责人视角，并参与讨论，但不能编辑任务。') }}
                </DooAlert>
                <DooAlert v-if="projectInvalid" type="danger" class="mt-[18px]">
                    <span class="flex flex-wrap items-center justify-center gap-2">
                        {{ task['project_deleted'] ? $L('当前任务所属项目已被删除') : $L('当前任务所属项目已归档') }}
                        <DooButton v-if="!readonly" type="danger" size="small" :loading="removing" @click="removeInvalid">{{ $L('删除任务') }}</DooButton>
                    </span>
                </DooAlert>
                <TaskReceive v-if="!projectInvalid && !readonly && task.task_user && owners.length === 0" ref="receiveBar" :task />

                <DooInput
                    ref="nameInput"
                    v-model="name"
                    type="textarea"
                    plain
                    :rows="1"
                    :autosize="{minRows: 1, maxRows: 8}"
                    :maxlength="255"
                    :readonly
                    class="mt-[18px] [&_textarea]:py-1 [&_textarea]:text-[24px] [&_textarea]:leading-[1.4] [&_textarea]:font-medium"
                    @keydown.enter="onNameEnter"
                    @blur="onNameBlur"
                />
                <TaskEditor
                    ref="editor"
                    v-model="content"
                    class="mt-2.5"
                    :placeholder="$L('详细描述...')"
                    :readonly
                    history
                    @save="onContentSave"
                    @history="historyOpen = true"
                />

                <div class="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-y-2.5">
                    <template v-if="shown('tag', tags.length > 0)">
                        <div :class="labelClass"><DooIcon :icon="Tag" />{{ $L('标签') }}</div>
                        <div :class="contentClass"><TaskTagField ref="tagField" :task :readonly /></div>
                    </template>

                    <template v-if="shown('priority', !!task.p_name)">
                        <div :class="labelClass"><DooIcon :icon="ArrowUpWideNarrow" />{{ $L('优先级') }}</div>
                        <div :class="contentClass">
                            <span ref="priorityText" class="flex" :class="!readonly && 'cursor-pointer'" @click="openPriority($event.currentTarget as Element)">
                                <TaskPriorityTag :color="task.p_color" class="px-[7px]">{{ task.p_name || $L('未设置') }}</TaskPriorityTag>
                            </span>
                        </div>
                    </template>

                    <template v-if="shown('owner', owners.length > 0)">
                        <div :class="labelClass"><DooIcon :icon="UserRound" />{{ $L('负责人') }}</div>
                        <div :class="contentClass">
                            <UserSelect
                                ref="ownerSelect"
                                class="py-0!"
                                :model-value="owners"
                                :multiple-max="10"
                                :title="$L(owners.length > 0 ? '修改负责人' : '选择任务负责人')"
                                :project-id="task.project_id"
                                :add-icon="false"
                                :disabled="readonly"
                                :before-submit="onOwner"
                            />
                        </div>
                    </template>

                    <template v-if="shown('assist', assists.length > 0)">
                        <div :class="labelClass"><DooIcon :icon="Users" />{{ $L('协助人员') }}</div>
                        <div :class="contentClass">
                            <UserSelect
                                ref="assistSelect"
                                class="py-0!"
                                :model-value="assists"
                                :multiple-max="10"
                                :title="$L(assists.length > 0 ? '修改协助人员' : '添加协助人员')"
                                :project-id="task.project_id"
                                :disabled-choice="assistDisabled"
                                :add-icon="false"
                                :disabled="readonly"
                                :before-submit="onAssist"
                            />
                        </div>
                    </template>

                    <template v-if="assignment">
                        <div :class="labelClass"><DooIcon :icon="Bot" />{{ $L('AI 员工') }}</div>
                        <div :class="contentClass"><TaskEmployeeChip :assignment :employee :owners /></div>
                    </template>

                    <template v-if="visibleShown">
                        <div :class="labelClass">
                            <DooIcon :icon="Eye" />
                            <span class="flex cursor-pointer items-center" @click="openVisibility($event.currentTarget as Element)">
                                {{ $L('可见性') }}<DooIcon :icon="ChevronDown" class="scale-90" />
                            </span>
                        </div>
                        <div :class="contentClass">
                            <span
                                v-if="visibility !== 3"
                                ref="visibilityText"
                                class="cursor-pointer"
                                @click="openVisibility($event.currentTarget as Element)"
                            >{{ visibility === 1 ? $L('项目人员可见') : $L('任务人员可见') }}</span>
                            <UserSelect
                                v-else
                                ref="appointorSelect"
                                v-model="appointor"
                                class="py-0!"
                                :title="$L('选择指定人员')"
                                :project-id="task.project_id"
                                :add-icon="false"
                                :disabled="readonly"
                                :before-submit="onAppointor"
                                @closed="onAppointorClosed"
                            />
                        </div>
                    </template>

                    <template v-if="shown('times', !!task.end_at)">
                        <div :class="labelClass">
                            <DooIcon :icon="Clock" />
                            <span class="cursor-pointer" @click="onTimeClick">{{ $L('截止时间') }}</span>
                        </div>
                        <div :class="contentClass">
                            <DooDatePicker
                                v-model="timeValue"
                                v-model:open="timeOpen"
                                type="datetimerange"
                                :format="TIME_FORMAT"
                                :value-format="TIME_FORMAT"
                                :shortcuts="timeShortcuts()"
                                :disabled="readonly"
                                confirm
                                @ok="editTimes(task, pickedTimes(timeValue))"
                                @clear="editTimes(task, [])"
                            >
                                <!-- 每行和左侧标签一样高（32px），折行时第一行仍与标签居中对齐 -->
                                <span class="flex flex-wrap items-center gap-x-2.5 leading-8">
                                    <span class="cursor-pointer" @click.stop="onTimeClick">{{ timeText }}</span>
                                    <template v-if="!task.complete_at && task.end_at">
                                        <DooTag v-if="within24Hours" :type="countdownType" class="cursor-pointer" @click.stop="onTimeClick">
                                            <DooIcon :icon="Clock" class="mr-1" />{{ countdown(task.end_at) }}
                                        </DooTag>
                                        <DooTag v-if="task.overdue" type="danger" class="cursor-pointer" @click.stop="onTimeClick">{{ $L('超期未完成') }}</DooTag>
                                    </template>
                                </span>
                            </DooDatePicker>
                        </div>
                    </template>

                    <template v-if="shown('loop', hasLoop(task.loop))">
                        <div :class="labelClass"><DooIcon :icon="Repeat" />{{ $L('重复周期') }}</div>
                        <div :class="contentClass">
                            <span
                                ref="loopText"
                                v-tooltip.right="task.loop_at ? `${$L('下个周期')}: ${task.loop_at}` : ''"
                                :class="!readonly && 'cursor-pointer'"
                                @click="openLoop($event.currentTarget as Element)"
                            >{{ loopLabel }}</span>
                        </div>
                    </template>

                    <TaskCustomFields v-if="!task.parent_id" ref="customFieldsRef" :task :readonly :revealed-ids="revealedFieldIds" />

                    <template v-if="files.length > 0">
                        <div :class="labelClass"><DooIcon :icon="Paperclip" />{{ $L('附件') }}</div>
                        <div :class="contentClass" class="flex-col items-stretch">
                            <TaskFiles :task :readonly class="mt-1" />
                            <span v-if="!readonly" class="mt-0.5 flex h-8 w-fit cursor-pointer items-center gap-2 text-text-4 hover:text-text-3" @click="pickFiles">
                                <DooIcon :icon="Plus" class="text-[18px]" />{{ $L('添加附件') }}
                            </span>
                        </div>
                    </template>

                    <template v-if="shown('subtask', subtasks.length > 0)">
                        <div :class="labelClass"><DooIcon :icon="ListTree" />{{ $L('子任务') }}</div>
                        <div :class="stackClass">
                            <ul v-if="subtasks.length > 0" class="mt-[3px] mb-1 flex flex-col gap-1">
                                <SubtaskRow v-for="item in subtasks" :key="item.id" ref="subRows" :task="item" :parent="task" :readonly />
                            </ul>
                            <template v-if="!readonly">
                                <DooInput
                                    v-if="subOpen"
                                    ref="subInput"
                                    v-model="subName"
                                    :placeholder="$L('+ 输入子任务，回车添加子任务')"
                                    @blur="onSubBlur"
                                    @keydown.enter.prevent="addSub"
                                >
                                    <template v-if="subLoading" #suffix>
                                        <DooIcon :icon="LoaderCircle" class="animate-spin" />
                                    </template>
                                </DooInput>
                                <!-- 跟输入框一样高，点开时不跳；只有文字可点 -->
                                <span v-else class="flex h-(--control-height-md) w-fit cursor-pointer items-center gap-2 text-text-4 hover:text-text-3" @click="openSubInput">
                                    <DooIcon :icon="Plus" class="text-[18px]" />{{ $L('添加子任务') }}
                                </span>
                            </template>
                        </div>
                    </template>

                    <template v-if="!task.parent_id">
                        <div v-show="relatedCount > 0" :class="labelClass"><DooIcon :icon="Hash" />{{ $L('关联任务') }}</div>
                        <div v-show="relatedCount > 0" :class="stackClass">
                            <RelatedTasks :task :readonly class="mt-0.5 w-full" @count="relatedCount = $event" />
                        </div>
                    </template>
                </div>

                <div v-if="addLabels.length > 0" class="mt-3 mb-2.5 max-w-full">
                    <span class="flex h-8 w-fit max-w-full cursor-pointer items-center gap-2 text-text-4 hover:text-text-3" @click="openAdd">
                        <DooIcon :icon="Plus" class="shrink-0 text-[18px]" />
                        <span class="shrink-0 whitespace-nowrap">{{ $L('添加') }}</span>
                        <em class="truncate not-italic">{{ addLabels.join(' / ') }}</em>
                    </span>
                </div>
            </div>
        </div>

        <TaskDialogColumn ref="dialogColumn" v-model:nav="nav" :task :readonly :sticky :modal />

        <TaskExistTips ref="existTips" />
        <TaskDelayModal ref="delayModal" />
        <TaskContentHistory v-model:open="historyOpen" :task-id="task.id" :task-name="task.name" />
    </div>
</template>
