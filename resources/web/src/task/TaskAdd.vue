<script setup lang="ts">
/**
 * 新建任务（命令 task.add，可带预设）：项目 / 列表、任务模板、名称、详细描述、优先级与计划时间，高级选项里设负责人、协助人员、可见性、子任务
 * - 每次打开从空白开始：项目按 预设 → 当前打开的项目 → 上次用的 → 第一个，列表按 预设 → 上次用的 → 第一个（没缓存列表时现取）；优先级用默认的
 * - 模板：本项目有模板显示本项目的，否则显示别的项目最常用的几个，还有更多时可搜索；本项目的默认模板自动套用；已改过内容时套模板先确认
 * - 名称回车提交、Shift+回车换行；设了负责人时先查计划时间冲突
 * - 选整天的计划时间时换成系统设置的上下班时间；协助人员不能和负责人重复，协助人员为空且自己不是负责人时默认是自己
 * - 详细描述用任务描述编辑器（宽屏右键出工具栏，触屏点开全屏编辑）
 * - 名称右侧 AI 按钮（AI 可用时）：生成标题、详细说明和子任务，应用后填入（有子任务时展开高级选项，子任务负责人沿用主任务第一个负责人，没有就是自己）
 */
import {computed, nextTick, onScopeDispose, reactive, ref, useTemplateRef, watch} from 'vue'
import {useRoute} from 'vue-router'
import {ChevronDown, Clock, Share2, Sparkles} from 'lucide-vue-next'
import {alertApiError} from '@/api/feedback'
import {$L} from '@/i18n'
import {useMicroAppStore} from '@/microapp/store'
import {useColumnStore} from '@/project/columns'
import FieldValueInput from '@/project/fields/FieldValueInput.vue'
import {resolveClientDefaultValue, satisfiesFieldRequired} from '@/project/fields/format'
import {useProjectFieldStore} from '@/project/fields/store'
import {useProjectStore} from '@/project/store'
import {useProjectTemplateStore, type TaskTemplate} from '@/project/templates'
import {shellOpenNative} from '@/shared-webview/shell'
import {registerCommand, runCommand} from '@/shell/commands'
import {useSystemStore} from '@/system/settings'
import {dialog} from '@/ui/dialog'
import type DooInput from '@/ui/DooInput.vue'
import {openMenu} from '@/ui/menu'
import {toast} from '@/ui/toast'
import {useTouch} from '@/ui/viewport'
import type {SelectKey} from '@/user/select/items'
import UserSelect from '@/user/select/UserSelect.vue'
import {renderMarkdown} from '@/ui/markdown/render'
import {useUserStore} from '@/user/store'
import {addTask} from './actions'
import {parseTaskOutput, renderTaskOutput, taskBackground, taskMessages} from './ai'
import {nativeTaskAddPreset, resolveAddTarget, saveAddTarget, templateChips} from './add'
import {useTaskPriorityStore, type TaskPriority} from './priority'
import TaskEditor from './editor/TaskEditor.vue'
import ProjectColumnSelect from './ProjectColumnSelect.vue'
import TaskExistTips from './TaskExistTips.vue'
import TaskTemplateBrowser from './TaskTemplateBrowser.vue'
import {DEFAULT_WORK_TIME, priorityTimes, timeShortcuts, timesDays, TIME_FORMAT, withWorkTime} from './times'
import type {TaskAddPreset} from './types'

const MAX_USERS = 10
const NAME_MAX = 255

/** 1 项目人员、2 任务人员、3 指定成员 */
type Visibility = 1 | 2 | 3

interface SubtaskDraft {
    name: string
    owner: SelectKey[]
    times: string[]
}

const route = useRoute()
const projectStore = useProjectStore()
const columnStore = useColumnStore()
const fieldStore = useProjectFieldStore()
const templateStore = useProjectTemplateStore()
const priorityStore = useTaskPriorityStore()
const system = useSystemStore()
const userStore = useUserStore()
const microApps = useMicroAppStore()
const touch = useTouch()
const nameInput = useTemplateRef<InstanceType<typeof DooInput>>('nameInput')
const existTips = useTemplateRef<InstanceType<typeof TaskExistTips>>('existTips')
const appointorSelect = useTemplateRef<InstanceType<typeof UserSelect>>('appointorSelect')

const open = ref(false)
const loading = ref(false)
const advanced = ref(false)
const timeOpen = ref(false)
const browserOpen = ref(false)
const subName = ref('')
const templateId = ref(0)
/** 套模板后的名称和内容（之后改过才算有修改） */
const templateBase = reactive({name: '', content: ''})
let onClose: (() => void) | undefined

const data = reactive({
    name: '',
    content: '',
    project_id: 0,
    column_id: 0,
    times: [] as string[],
    owner: [] as SelectKey[],
    assist: [] as SelectKey[],
    p_level: 0,
    p_name: '',
    p_color: '',
    visibility_appoint: 1 as Visibility,
    visibility_appointor: [] as SelectKey[],
    subtasks: [] as SubtaskDraft[],
})
/** 选「指定成员」前的可见性（没选人时退回） */
let lastVisibility: Visibility = 1

const workTime = computed(() => system.settings.task_default_time ?? DEFAULT_WORK_TIME)
const shortcuts = computed(() => timeShortcuts())
const project = computed(() => projectStore.find(data.project_id))
const projectFields = computed(() => fieldStore.fieldsOf(data.project_id).filter(item => item.enabled))
const requiredCustomFields = computed(() => projectFields.value.filter(item => item.is_required))
const optionalCustomFields = computed(() => projectFields.value.filter(item => !item.is_required))
const customValues = reactive<Record<number, unknown>>({})
let activeTemplateFields: Record<string, unknown> | null = null

function resetCustomFieldValues() {
    for (const key of Object.keys(customValues)) {
        delete customValues[Number(key)]
    }
    const members = new Set((project.value?.project_user ?? []).map(item => item.userid))
    for (const field of projectFields.value) {
        const tplVal = activeTemplateFields ? activeTemplateFields[String(field.id)] : undefined
        customValues[field.id] = tplVal !== undefined && tplVal !== null && tplVal !== ''
            ? resolveClientDefaultValue({...field, default_value: tplVal}, members)
            : resolveClientDefaultValue(field, members)
    }
}
const templateShare = computed(() => project.value?.task_template_share !== 'close')
const chips = computed(() => templateChips(templateStore.taskTemplates, data.project_id, templateShare.value))
const days = computed(() => timesDays(data.times))
const target = computed({
    get: () => [data.project_id, data.column_id],
    set: ([projectId, columnId]) => {
        data.project_id = projectId ?? 0
        data.column_id = columnId ?? 0
    },
})

/** 计划时间：选整天时换成上下班时间 */
function setTimes(owner: {times: string[]}, value: unknown) {
    owner.times = withWorkTime(Array.isArray(value) ? value.map(String) : [], workTime.value)
}

watch(() => data.owner, owner => {
    data.assist = data.assist.filter(id => !owner.includes(id))
    if (data.assist.length === 0 && !owner.includes(userStore.userId)) {
        data.assist = [userStore.userId]
    }
})

watch(() => data.project_id, projectId => {
    activeTemplateFields = null
    if (open.value && projectId > 0) {
        templateStore.loadTaskTemplates(projectId).then(applyDefaultTemplate).catch(error => console.warn('[task]', error))
        fieldStore.load(projectId).then(resetCustomFieldValues).catch(error => console.warn('[task]', error))
    }
})

watch(() => [data.project_id, data.column_id] as const, ([projectId, columnId]) => {
    if (open.value && projectId > 0 && columnId > 0) {
        saveAddTarget(projectId, columnId)
    }
})

watch(open, show => {
    if (!show) {
        onClose?.()
        onClose = undefined
    }
})

// App 共享 WebView 里交给原生：先开半屏快速添加（可展开成整页），旧安装包没有时开整页（日历拖出的时间块随即清掉）
onScopeDispose(registerCommand('task.add', (preset = {}) => {
    const params = {preset: nativeTaskAddPreset(preset)}
    if (shellOpenNative('taskQuickAdd', params) || shellOpenNative('taskAdd', params)) {
        preset.onClose?.()
        return
    }
    void show(preset)
}))

async function show(preset: TaskAddPreset) {
    onClose?.()
    onClose = preset.onClose
    Object.assign(data, {
        name: '', content: '', project_id: 0, column_id: 0, times: [], owner: [], assist: [],
        p_level: 0, p_name: '', p_color: '', visibility_appoint: 1, visibility_appointor: [], subtasks: [],
    })
    advanced.value = false
    timeOpen.value = false
    subName.value = ''
    templateId.value = 0
    activeTemplateFields = null
    templateStore.taskTemplates = []
    const priority = priorityStore.defaultItem
    if (priority) {
        choosePriority(priority)
    }
    open.value = true
    system.load().catch(error => console.warn('[task]', error))
    await initTarget(preset)
    applyPreset(preset)
    templateBase.name = data.name
    templateBase.content = data.content
    focusName()
}

async function initTarget(preset: TaskAddPreset) {
    const routeProject = route.name === 'manage-project' ? Number(route.params.projectId) : 0
    const place = await resolveAddTarget(preset.project_id ?? 0, preset.column_id ?? 0, routeProject)
    if (place && open.value) {
        data.project_id = place.project.id
        data.column_id = place.column.id
    }
}

function applyPreset(preset: TaskAddPreset) {
    if (preset.name) {
        data.name = preset.name
    }
    if (preset.content) {
        data.content = preset.content
    }
    if (preset.times) {
        data.times = [...preset.times]
    }
    if (preset.owner) {
        data.owner = [...preset.owner]
    }
    if (preset.p_level !== undefined) {
        data.p_level = preset.p_level
        data.p_name = preset.p_name ?? ''
        data.p_color = preset.p_color ?? ''
    }
}

function focusName() {
    // 触屏不自动聚焦，免得一打开就弹出软键盘
    if (!touch.value) {
        void nextTick(() => nameInput.value?.focus())
    }
}

function choosePriority(item: TaskPriority) {
    data.times = priorityTimes(Number(item.days) || 0, workTime.value)
    data.p_level = item.priority
    data.p_name = item.name
    data.p_color = item.color
}

function priorityTip(item: TaskPriority) {
    const itemDays = Number(item.days) || 0
    return itemDays > 0 ? `${item.name} (${itemDays}${$L('[day_unit].天')})` : `${item.name} (${$L('无时间限制')})`
}

function applyTemplate(item: TaskTemplate) {
    templateId.value = item.id
    data.name = item.title ?? ''
    data.content = item.content ?? ''
    templateBase.name = data.name
    templateBase.content = data.content
    activeTemplateFields = item.custom_fields && typeof item.custom_fields === 'object' ? item.custom_fields : null
    resetCustomFieldValues()
    focusName()
}

async function setTemplate(item: TaskTemplate) {
    if (!templateShare.value && item.project_id !== data.project_id) {
        return
    }
    const changed = (data.name !== '' && data.name !== templateBase.name) || (data.content !== '' && data.content !== templateBase.content)
    if (changed && !await dialog.confirm({okType: 'warning', content: $L('当前已有修改的内容，是否要覆盖？')})) {
        return
    }
    applyTemplate(item)
}

// 默认模板只取本项目的，免得别的项目的模板抢占本项目的新任务
function applyDefaultTemplate() {
    const item = templateStore.taskTemplates.find(template => template.is_default && template.project_id === data.project_id)
    if (item) {
        void setTemplate(item)
    }
}

function chooseVisibility(event: MouseEvent) {
    openMenu({
        target: event.currentTarget as Element,
        items: [
            {label: $L('项目人员'), command: 1, checked: data.visibility_appoint === 1},
            {label: $L('任务人员'), command: 2, checked: data.visibility_appoint === 2},
            {label: $L('指定成员'), command: 3, checked: data.visibility_appoint === 3},
        ],
        onSelect: ({command}) => {
            const value = command as Visibility
            if (value === data.visibility_appoint) {
                return
            }
            if (value === 3) {
                lastVisibility = data.visibility_appoint
                data.visibility_appoint = 3
                void nextTick(() => appointorSelect.value?.open())
            } else {
                data.visibility_appoint = value
            }
        },
    })
}

function onAppointorClosed() {
    if (data.visibility_appointor.length === 0) {
        data.visibility_appoint = lastVisibility
    }
}

function addSubtask() {
    const name = subName.value.trim()
    if (name) {
        data.subtasks.push({name, owner: [userStore.userId], times: []})
        subName.value = ''
    }
}

function openAi() {
    runCommand('ai.assistant', {
        sessionKey: 'task-create',
        title: $L('AI 任务助手'),
        placeholder: $L('请简要描述任务目标、背景或预期交付，AI 将生成标题、详细说明和子任务'),
        onBeforeSend: context => {
            const template = templateStore.taskTemplates.find(item => item.id === templateId.value)
            return taskMessages(taskBackground({
                name: data.name,
                content: data.content,
                template: template ? {name: template.name ?? '', content: template.content ?? ''} : null,
                hasOwner: data.owner.length > 0,
                hasTimes: data.times.length > 0,
                priorityName: data.p_name,
                projectName: project.value?.name ?? '',
                columnName: columnStore.ofProject(data.project_id).find(column => column.id === data.column_id)?.name ?? '',
                subtasks: data.subtasks.map(item => item.name),
            }), context)
        },
        onRender: ({rawOutput}) => renderTaskOutput(rawOutput),
        onApply: ({rawOutput}) => {
            const parsed = parseTaskOutput(rawOutput)
            if (!parsed) {
                void dialog.error($L('AI 内容解析失败，请重试'))
                return false
            }
            if (parsed.title) {
                data.name = parsed.title
            }
            if (parsed.description) {
                data.content = renderMarkdown(parsed.description)
            }
            if (parsed.subtasks.length > 0) {
                const owner = data.owner.length > 0 ? [data.owner[0]!] : [userStore.userId]
                data.subtasks = parsed.subtasks.map(name => ({name, owner: [...owner], times: []}))
                advanced.value = true
            }
        },
        onAfterApply: () => {
            if (!touch.value && data.name) {
                nameInput.value?.focus()
            }
        },
    })
}

function onNameEnter(event: KeyboardEvent) {
    if (!event.shiftKey) {
        event.preventDefault()
        void submit()
    }
}

async function submit() {
    if (loading.value) {
        return
    }
    if (!data.name.trim()) {
        toast.error($L('任务描述不能为空'))
        return
    }
    for (const field of requiredCustomFields.value) {
        if (!satisfiesFieldRequired(field, customValues[field.id])) {
            toast.error($L('请填写必填字段「(*)」', field.name))
            return
        }
    }
    loading.value = true
    try {
        const owners = data.owner.filter((id): id is number => typeof id === 'number')
        if (owners.length > 0 && !await existTips.value?.check({owners, times: data.times})) {
            return
        }
        const template = templateStore.taskTemplates.find(item => item.id === templateId.value)
        const customPayload: Record<string, unknown> = {}
        for (const field of projectFields.value) {
            if (field.id in customValues) {
                customPayload[String(field.id)] = customValues[field.id]
            }
        }
        const {msg} = await addTask({
            ...data,
            custom_fields: customPayload,
            subtasks: data.subtasks.map(item => ({...item, times: item.times.length === 2 ? item.times : []})),
            template_id: template && (templateShare.value || template.project_id === data.project_id) ? template.id : 0,
        })
        toast.success(msg)
        open.value = false
    } catch (error) {
        alertApiError(error)
    } finally {
        loading.value = false
    }
}

function subtaskTitle(item: SubtaskDraft) {
    return item.times.length === 2 ? item.times.join(' ~ ') : undefined
}
</script>

<template>
    <DooModal v-model:open="open" :width="640">
        <!-- 没有标题：项目选择与右上角关闭按钮同一行，右边让出关闭按钮 -->
        <div class="-mt-2 mb-5 flex items-center pr-6 pb-2">
            <ProjectColumnSelect v-model="target" plain class="min-w-0 flex-1" />
        </div>
        <ul v-if="chips.list.length > 0 || chips.more" class="mb-5 flex flex-wrap gap-2">
            <li
                v-for="item in chips.list"
                :key="item.id"
                class="flex cursor-pointer items-center gap-1 rounded-full px-3.5 py-1.5 leading-5 transition-colors duration-300"
                :class="[templateId === item.id ? 'bg-primary text-on-accent' : 'bg-fill hover:bg-fill-pressed', item.project_id !== data.project_id && 'pl-2']"
                :title="item.project_id !== data.project_id ? $L('来自(*)', String(item.project_name ?? '')) : undefined"
                @click="setTemplate(item)"
            >
                <DooIcon v-if="item.project_id !== data.project_id" :icon="Share2" class="text-[12px]" />
                {{ item.name }}
            </li>
            <li v-if="chips.more" class="cursor-pointer rounded-full bg-fill px-3.5 py-1.5 leading-5 transition-colors duration-300 hover:bg-fill-pressed" @click="browserOpen = true">{{ $L('更多') }}...</li>
        </ul>

        <div class="flex items-start gap-2">
            <DooInput
                ref="nameInput"
                v-model="data.name"
                type="textarea"
                plain
                class="flex-1 [&_textarea]:py-1 [&_textarea]:text-[24px] [&_textarea]:leading-[1.4] [&_textarea]:font-medium"
                :rows="1"
                :autosize="{minRows: 1, maxRows: 8}"
                :maxlength="NAME_MAX"
                :placeholder="$L('任务描述')"
                enterkeyhint="done"
                @enter="onNameEnter"
            />
            <button
                v-if="microApps.assistantVisible"
                type="button"
                class="mt-1.5 flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-[20px] text-text-3 transition-colors hover:bg-fill hover:text-primary"
                :aria-label="$L('AI 生成')"
                :title="$L('AI 生成')"
                @click="openAi"
            >
                <DooIcon :icon="Sparkles" />
            </button>
        </div>
        <TaskEditor
            v-model="data.content"
            class="mt-6"
            :placeholder="touch ? $L('详细描述，选填...') : $L('详细描述，选填...（点击右键使用工具栏）')"
            :placeholder-full="$L('详细描述...')"
        />

        <!-- 必填自定义字段直接在基础表单展示（无边框、紧凑间距） -->
        <DooForm v-if="requiredCustomFields.length > 0" class="mt-4 [&>*]:mb-3 [&>*:last-child]:mb-0" :label-width="108">
            <DooFormItem v-for="field in requiredCustomFields" :key="field.id" :label="field.name" required>
                <FieldValueInput v-model="customValues[field.id]" :field :project-id="data.project_id" />
            </DooFormItem>
        </DooForm>

        <!-- 行高固定 34（触屏按钮更高也不撑开），下面高级选项框上移半行，边框正好穿过这一行的中线 -->
        <div
            class="relative z-[1] box-content flex h-[34px] items-center narrow:-mr-2 narrow:justify-between narrow:pr-2"
            :class="requiredCustomFields.length > 0 ? 'pt-5' : 'pt-[42px]'"
        >
            <!-- 按钮底色半透明，垫一层表面色免得透出框线 -->
            <span class="flex shrink-0 rounded-(--control-radius-md) bg-surface transition-[margin] duration-200" :class="advanced && 'ml-6 narrow:ml-2'">
                <DooButton @click="advanced = !advanced">{{ $L('高级选项') }}</DooButton>
            </span>
            <ul class="ml-6 flex h-[34px] items-center gap-[3px] overflow-x-auto overflow-y-hidden [scrollbar-width:none] narrow:ml-2">
                <li v-for="item in priorityStore.list" :key="item.priority">
                    <DooColorSwatch
                        v-tooltip="priorityTip(item)"
                        :color="item.color"
                        :checked="data.p_name === item.name"
                        class="cursor-pointer text-[34px]"
                        @click="choosePriority(item)"
                    />
                </li>
            </ul>
            <DooDatePicker
                v-if="days > 0 || timeOpen"
                v-model:open="timeOpen"
                :model-value="data.times"
                type="datetimerange"
                :shortcuts="shortcuts"
                :value-format="TIME_FORMAT"
                format="YYYY/MM/DD HH:mm"
                :placeholder="$L('选择计划范围')"
                placement="bottom"
                @update:model-value="setTimes(data, $event)"
            >
                <div class="relative ml-5 flex cursor-pointer items-center narrow:ml-1">
                    <DooIcon :icon="Clock" class="text-[30px]" />
                    <em
                        class="absolute -top-[5px] left-4 h-5 min-w-5 scale-80 rounded-full bg-primary px-1.5 text-center text-[12px] leading-5 whitespace-nowrap text-on-accent not-italic tabular-nums ring-1 ring-surface"
                        :style="data.p_color ? {backgroundColor: data.p_color} : undefined"
                    >{{ days }}</em>
                </div>
            </DooDatePicker>
        </div>

        <DooForm v-if="advanced" class="-mt-[17px] rounded-lg border border-border px-8 pt-[46px] pb-1.5 narrow:px-4">
            <DooFormItem :label="$L('计划时间')">
                <DooDatePicker
                    :model-value="data.times"
                    type="datetimerange"
                    :shortcuts="shortcuts"
                    :value-format="TIME_FORMAT"
                    format="YYYY/MM/DD HH:mm"
                    :placeholder="$L('选择计划范围')"
                    @update:model-value="setTimes(data, $event)"
                />
            </DooFormItem>
            <DooFormItem :label="$L('负责人')">
                <UserSelect
                    v-model="data.owner"
                    contextmenu-remove
                    :multiple-max="MAX_USERS"
                    :title="$L('选择任务负责人')"
                    :project-id="data.project_id"
                    :avatar-size="24"
                    border
                />
            </DooFormItem>
            <DooFormItem :label="$L('协助人员')">
                <UserSelect
                    v-model="data.assist"
                    contextmenu-remove
                    :multiple-max="MAX_USERS"
                    :title="$L('选择任务协助人员')"
                    :project-id="data.project_id"
                    :disabled-choice="data.owner"
                    :avatar-size="24"
                    border
                />
            </DooFormItem>
            <DooFormItem>
                <template #label>
                    <span class="inline-flex cursor-pointer items-center gap-0.5" @click="chooseVisibility">
                        {{ $L('可见性') }}
                        <DooIcon :icon="ChevronDown" class="text-[14px]" />
                    </span>
                </template>
                <DooInput
                    v-if="data.visibility_appoint !== 3"
                    class="cursor-pointer [&_input]:cursor-pointer"
                    :model-value="data.visibility_appoint === 1 ? $L('项目人员可见') : $L('任务人员可见')"
                    readonly
                    @click="chooseVisibility"
                />
                <UserSelect
                    v-else
                    ref="appointorSelect"
                    v-model="data.visibility_appointor"
                    :avatar-size="24"
                    :title="$L('选择指定人员')"
                    :project-id="data.project_id"
                    border
                    @closed="onAppointorClosed"
                />
            </DooFormItem>
            <DooFormItem v-for="field in optionalCustomFields" :key="field.id" :label="field.name">
                <FieldValueInput v-model="customValues[field.id]" :field :project-id="data.project_id" />
            </DooFormItem>
            <div class="mb-6 rounded-md bg-fill px-4 py-3">
                <template v-if="data.subtasks.length > 0">
                    <div class="mb-3 grid grid-cols-[minmax(0,6fr)_minmax(0,4fr)_minmax(0,2fr)] items-center gap-[7px]">
                        <div>{{ $L('任务描述') }}</div>
                        <div>{{ $L('计划时间') }}</div>
                        <div>{{ $L('负责人') }}</div>
                    </div>
                    <div v-for="(item, index) in data.subtasks" :key="index" class="mb-3 grid grid-cols-[minmax(0,6fr)_minmax(0,4fr)_minmax(0,2fr)] items-center gap-[7px]">
                        <DooInput v-model="item.name" :maxlength="NAME_MAX" clearable @clear="data.subtasks.splice(index, 1)" />
                        <div :title="subtaskTitle(item)">
                            <DooDatePicker
                                :model-value="item.times"
                                type="datetimerange"
                                :shortcuts="shortcuts"
                                :value-format="TIME_FORMAT"
                                format="YYYY/MM/DD HH:mm"
                                :placeholder="$L('选择时间')"
                                @update:model-value="setTimes(item, $event)"
                            />
                        </div>
                        <UserSelect
                            v-model="item.owner"
                            contextmenu-remove
                            :multiple-max="1"
                            :title="$L('选择负责人')"
                            :project-id="data.project_id"
                            :avatar-size="24"
                            border
                        />
                    </div>
                </template>
                <DooInput
                    v-model="subName"
                    :class="!subName && '[&>div]:border-transparent! [&>div]:bg-transparent!'"
                    :placeholder="$L('+ 输入子任务，回车添加子任务')"
                    @enter="addSubtask"
                />
            </div>
        </DooForm>

        <TaskExistTips ref="existTips" />
        <TaskTemplateBrowser v-if="templateShare" v-model:open="browserOpen" :current-project-id="data.project_id" @pick="setTemplate" />

        <template #footer>
            <DooButton @click="open = false">{{ $L('取消') }}</DooButton>
            <DooButton type="primary" :loading="loading" @click="submit">{{ $L('添加任务') }}</DooButton>
        </template>
    </DooModal>
</template>
