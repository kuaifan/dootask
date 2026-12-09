<script setup lang="ts">
/**
 * 项目面板：标题、成员头像、添加任务、搜索、项目群聊、更多菜单，描述、显示已完成、任务筛选、版面切换（看板 / 表格 / 甘特）
 * - 竖屏：标题栏吸顶带返回，点标题弹出完整名称，点描述原地展开 / 收起（点链接不切换）
 * - 负责人视角只读：顶部提示，菜单只剩收藏和记录类，不能添加任务
 * - 切换项目时重新拉工作流、清空筛选
 * - 版面通过 PROJECT_PANEL 拿到搜索、筛选后的任务
 * - 更多菜单里的设置、成员、记录类打开对应的抽屉 / 弹窗（同时只开一个）；可管理时点成员头像打开成员管理
 */
import {computed, provide, ref, useTemplateRef, watch} from 'vue'
import {useRouter} from 'vue-router'
import {CircleX, Ellipsis, Funnel, LayoutGrid, Menu, MessagesSquare, Plus, Search} from 'lucide-vue-next'
import {get} from '@/api/client'
import {checkFavorite, toggleFavorite} from '@/app/favorite'
import {usePageTitle} from '@/app/title'
import {windowState} from '@/app/window-state'
import {dialogNum} from '@/dialog/rules'
import {useDialogStore} from '@/dialog/store'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import NavBack from '@/shell/mobile/NavBack.vue'
import {stackBack} from '@/shell/mobile/navigation'
import {tabLocation} from '@/shell/tabs'
import {useTaskStore} from '@/task/store'
import type {Task} from '@/task/types'
import {dialog} from '@/ui/dialog'
import type {DropdownEntry} from '@/ui/dropdown'
import MarkdownView from '@/ui/markdown/MarkdownView.vue'
import UserAvatarTip from '@/user/UserAvatarTip.vue'
import {useUserBasicStore} from '@/user/basic'
import {useUserStore} from '@/user/store'
import ProjectInviteLinkModal from '../manage/ProjectInviteLinkModal.vue'
import ProjectMemberModal from '../manage/ProjectMemberModal.vue'
import ProjectPermissionDrawer from '../manage/ProjectPermissionDrawer.vue'
import ProjectSettingDrawer from '../manage/ProjectSettingDrawer.vue'
import ProjectTransferModal from '../manage/ProjectTransferModal.vue'
import ProjectLogDrawer from '../records/ProjectLogDrawer.vue'
import TaskRecordsDrawer from '../records/TaskRecordsDrawer.vue'
import ProjectGantt from '../gantt/ProjectGantt.vue'
import TaskTagDrawer from '../tags/TaskTagDrawer.vue'
import ProjectFieldDrawer from '../fields/ProjectFieldDrawer.vue'
import {useProjectFieldStore} from '../fields/store'
import TaskTemplateDrawer from '../templates/TaskTemplateDrawer.vue'
import WorkflowDrawer from '../workflow/WorkflowDrawer.vue'
import {buildFilterGroups, clearFilterGroup, emptyFlowFilter, filterTrigger, flowFilterCount, matchesFlowFilter, toggleFilter, type FilterItem, type FlowFilter, type FlowFilterKey, type ProjectFlow} from '../flow-filter'
import {DooGantt} from '../icons'
import {canManageProject, headerMembers, projectMenu, projectRole, type ProjectMenuCommand} from '../panel-menu'
import {useProjectParameterStore, type ProjectMenuType} from '../parameters'
import {useProjectStore, type Project} from '../store'
import {matchesSearch, PROJECT_PANEL} from './context'
import BoardView from './BoardView.vue'
import FlowFilterDropdown from './FlowFilterDropdown.vue'
import TableGroupDropdown from './TableGroupDropdown.vue'
import TableView from './TableView.vue'

const {project: source} = defineProps<{
    project: Project
}>()

const router = useRouter()
const projects = useProjectStore()
const parameters = useProjectParameterStore()
const fieldStore = useProjectFieldStore()
const taskStore = useTaskStore()
const dialogs = useDialogStore()
const basic = useUserBasicStore()
const user = useUserStore()

const searchInput = useTemplateRef<{focus: (options?: {cursor?: 'end'}) => void}>('searchInput')

const project = computed(() => source)
const projectId = computed(() => source.id)
const role = computed(() => projectRole(source, user.userId))
const readonly = computed(() => role.value === 'readonly')
const manageable = computed(() => canManageProject(role.value))
const parameter = computed(() => parameters.get(projectId.value))

const tasks = computed(() => taskStore.tasks.filter(task => task.project_id === projectId.value && !task.archived_at && !!task.created_at))
const projectFields = computed(() => fieldStore.fieldsOf(projectId.value))
const completedCount = computed(() => tasks.value.filter(task => task.parent_id === 0 && !!task.complete_at).length)

const search = ref('')
const searchOpen = ref(false)
const filter = ref<FlowFilter>(emptyFlowFilter())
const filterOpen = ref(false)
const flows = ref<ProjectFlow[]>([])
const favorited = ref(false)
const descExpanded = ref(false)

type PanelCommand = Exclude<ProjectMenuCommand, 'favorite' | 'archived' | 'delete' | 'exit'>
const PANEL_COMMANDS: PanelCommand[] = ['setting', 'permissions', 'task_template', 'task_tag', 'custom_field', 'workflow', 'user', 'invite', 'transfer', 'log', 'archived_task', 'deleted_task']

/** 当前打开的抽屉 / 弹窗 */
const panel = ref<PanelCommand | ''>('')

function panelBind(command: PanelCommand) {
    return {
        'open': panel.value === command,
        'onUpdate:open': (value: boolean) => panel.value = value ? command : '',
    }
}

usePageTitle(() => source.name)

// 标题旁的转圈：拉项目、列表、任务超过 1 秒才显示
const loading = ref(false)
let loadingTimer: ReturnType<typeof setTimeout> | undefined
watch(() => projects.pageLoading > 0, busy => {
    clearTimeout(loadingTimer)
    if (busy) {
        loadingTimer = setTimeout(() => loading.value = true, 1000)
    } else {
        loading.value = false
    }
}, {immediate: true})

watch(projectId, async id => {
    filter.value = emptyFlowFilter()
    filterOpen.value = false
    descExpanded.value = false
    panel.value = ''
    favorited.value = false
    flows.value = []
    const [favorite, flowList] = await Promise.all([
        checkFavorite('project', id),
        get<ProjectFlow[]>('project/flow/list', {project_id: id}).then(({data}) => data, () => []),
        fieldStore.load(id).catch(() => []),
    ])
    if (id === projectId.value) {
        favorited.value = favorite
        flows.value = flowList
    }
}, {immediate: true})

// 成员头像：宽屏 8 个，其余 3 个；窄于 980 只显示负责人带人数
const portrait = computed(() => windowState.portrait)
const compactMembers = computed(() => windowState.width <= 980)
const members = computed(() => headerMembers(source, windowState.width > 1200 ? 8 : 3))
const memberCount = computed(() => source.project_user?.length ?? 0)

const unread = computed(() => {
    const item = source.dialog_id ? dialogs.find(source.dialog_id) : undefined
    return item ? dialogNum(item) : 0
})

const MENU_LABELS: Record<ProjectMenuCommand, string> = {
    setting: '项目设置',
    permissions: '权限设置',
    task_template: '任务模板',
    task_tag: '任务标签',
    custom_field: '自定义字段',
    workflow: '工作流设置',
    user: '成员管理',
    invite: '邀请链接',
    favorite: '收藏项目',
    log: '项目动态',
    archived_task: '已归档任务',
    deleted_task: '已删除任务',
    archived: '归档项目',
    transfer: '移交项目',
    delete: '删除项目',
    exit: '退出项目',
}

const menuItems = computed<DropdownEntry[]>(() => projectMenu(role.value).map(item => ({
    ...item,
    label: item.command === 'favorite' ? (favorited.value ? $L('取消收藏') : $L('收藏项目')) : $L(MENU_LABELS[item.command]),
})))

const filterGroups = computed(() => buildFilterGroups({
    flows: flows.value,
    tasks: tasks.value,
    members: (source.project_user ?? []).map(({userid}) => userid),
    nickname: userid => basic.request(userid)?.nickname,
    selected: filter.value,
    completedTask: parameter.value.completedTask,
    myId: user.userId,
    fields: projectFields.value,
}))
const trigger = computed(() => filterTrigger(filterGroups.value, filter.value, tasks.value, projectFields.value))
const triggerClass = computed(() => {
    const {active, tone, dot} = trigger.value
    if (tone) {
        return 'border-[color-mix(in_srgb,var(--tone)_10%,transparent)] bg-[color-mix(in_srgb,var(--tone)_10%,transparent)] text-(--tone)'
    }
    if (active) {
        return [
            'border-[color-mix(in_srgb,var(--color-primary)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-primary)_12%,transparent)] text-primary-text',
            dot && 'relative pl-[26px] after:absolute after:top-1/2 after:left-2 after:size-3 after:-translate-y-1/2 after:rounded-full after:bg-(--dot) after:content-[""]',
        ]
    }
    return 'border-border bg-surface'
})
const triggerStyle = computed(() => ({'--tone': trigger.value.tone || undefined, '--dot': trigger.value.dot || undefined}))

function matches(task: Task): boolean {
    return matchesFlowFilter(task, filter.value, projectFields.value) && matchesSearch(task, search.value, projectFields.value)
}

function taskHidden(task: Task): boolean {
    return (!parameter.value.completedTask && !!task.complete_at) || !matches(task)
}

provide(PROJECT_PANEL, {project, role, readonly, parameter, tasks, search, filter, matches, taskHidden})

function onFilterChange(key: FlowFilterKey, item: FilterItem, checked: boolean) {
    filter.value = toggleFilter(filter.value, key, item.value, checked)
    // 筛已完成状态但没显示已完成时，自动打开显示已完成
    if (checked && item.status === 'end' && !parameter.value.completedTask) {
        toggleCompleted()
    }
}

function onFilterClear(key?: FlowFilterKey) {
    filter.value = clearFilterGroup(filter.value, key)
}

function toggleCompleted() {
    taskStore.releaseCompleted()
    parameters.toggle(projectId.value, 'completedTask')
}

const VIEWS: Array<{type: ProjectMenuType, icon: typeof LayoutGrid | typeof DooGantt}> = [
    {type: 'column', icon: LayoutGrid},
    {type: 'table', icon: Menu},
    {type: 'gantt', icon: DooGantt},
]
const viewIndex = computed(() => Math.max(0, VIEWS.findIndex(({type}) => type === parameter.value.menuType)))

function switchView(type: ProjectMenuType) {
    parameters.set(projectId.value, {menuType: type})
}

function onSearchOpen(value: boolean) {
    // 有搜索文字时一直显示
    searchOpen.value = value || search.value !== ''
    if (value) {
        setTimeout(() => searchInput.value?.focus({cursor: 'end'}))
    }
}

function openChat() {
    if (source.dialog_id) {
        runCommand('dialog.open', source.dialog_id)
    }
}

function showName() {
    if (windowState.portrait) {
        void dialog.info({title: $L('项目名称'), content: source.name})
    }
}

function toggleDesc(event: MouseEvent) {
    if (windowState.portrait && !(event.target as HTMLElement).closest('a')) {
        descExpanded.value = !descExpanded.value
    }
}

function onBack() {
    stackBack(router, tabLocation('project'))
}

async function onFavorite() {
    const result = await toggleFavorite('project', projectId.value)
    if (result !== null) {
        favorited.value = result
    }
}

function confirmLeave(title: string, content: string, okType: 'warning' | 'danger', action: (id: number) => Promise<string>) {
    const id = projectId.value
    void dialog.confirm({title, content, okType, onOk: () => action(id)})
}

function onCommand(command: ProjectMenuCommand) {
    if (readonly.value && !['favorite', 'log', 'archived_task', 'deleted_task'].includes(command)) {
        return
    }
    switch (command) {
        case 'favorite':
            void onFavorite()
            break
        case 'archived':
            confirmLeave($L('归档项目'), $L('你确定要归档项目【(*)】吗？', source.name), 'warning', projects.archive)
            break
        case 'delete':
            confirmLeave($L('删除项目'), $L('你确定要删除项目【(*)】吗？', source.name), 'danger', projects.remove)
            break
        case 'exit':
            confirmLeave($L('退出项目'), $L('你确定要退出项目【(*)】吗？', source.name), 'danger', projects.exit)
            break
        default:
            if ((PANEL_COMMANDS as string[]).includes(command)) {
                panel.value = command as PanelCommand
            }
            break
    }
}

function onMembers() {
    if (manageable.value) {
        onCommand('user')
    }
}

</script>

<template>
    <div class="flex h-full w-0 flex-1 flex-col bg-surface-2 dark:bg-bg [@media(height<=700px)]:h-auto [@media(height<=700px)]:min-h-full" :class="parameter.menuType === 'gantt' && '[@media(height<=700px)]:h-full'">
        <div class="w-full flow-root pb-1" :class="portrait ? 'sticky top-0 z-2 bg-surface-2 px-4 pt-[calc(var(--safe-top)+12px)] dark:bg-bg' : 'relative titlebar-area px-8 pt-8'">
            <!-- 顶上一条拖动窗口（高度同侧栏顶部） -->
            <div v-if="!portrait" class="titlebar-drag absolute inset-x-0 top-0 h-[47px]" />
            <div class="float-left mb-2 flex items-center" :class="portrait && 'max-w-full'">
                <NavBack v-if="portrait" class="-ml-4" @click="onBack" />
                <h1 class="titlebar-no-drag relative font-semibold text-text select-text" :class="portrait ? 'truncate text-[22px]' : 'text-[28px]'" @click="showName">{{ project.name }}</h1>
                <DooSpin v-if="loading" class="ml-[18px] flex items-center" />
            </div>
            <ul class="float-right mb-2 flex items-center" :class="portrait ? 'mt-1 ml-6 justify-end' : 'mt-[3px]'">
                <li class="titlebar-no-drag relative ml-4 flex h-9 min-w-9 items-center justify-center rounded-full" :class="manageable ? 'cursor-pointer' : 'cursor-default'" @click="onMembers">
                    <ul class="flex items-center">
                        <li class="relative transition-transform hover:scale-105">
                            <span class="flex rounded-full border-2 border-surface">
                                <UserAvatarTip v-if="project.owner_userid" :userid="project.owner_userid" :size="32" :open-delay="0">
                                    <p>{{ $L('项目负责人') }}</p>
                                </UserAvatarTip>
                            </span>
                            <DooBadge v-if="compactMembers && members.length > 0" class="absolute -top-[5px] left-[23px]" type="neutral" size="small" :count="memberCount" />
                        </li>
                        <template v-if="!compactMembers">
                            <template v-for="item in members" :key="item">
                                <li v-if="item === 'more'" class="z-1 -ml-1.5 flex h-8 w-[30px] items-center justify-center text-[17px] text-text-4">
                                    <DooIcon v-tooltip="$L('共(*)个成员', memberCount)" :icon="Ellipsis" />
                                </li>
                                <li v-else class="relative -ml-1.5 transition-transform hover:scale-105">
                                    <span class="flex rounded-full border-2 border-surface">
                                        <UserAvatarTip :userid="item" :size="32" :open-delay="0">
                                            <p v-if="project.deputy_userids?.includes(item)">{{ $L('项目管理员') }}</p>
                                        </UserAvatarTip>
                                    </span>
                                </li>
                            </template>
                        </template>
                    </ul>
                </li>
                <li v-if="!readonly" v-tooltip="$L('添加任务')" role="button" :aria-label="$L('添加任务')" class="relative ml-4 flex size-9 cursor-pointer items-center justify-center rounded-full bg-fill transition-shadow hover:shadow-sm" @click="runCommand('task.add', {project_id: projectId})">
                    <DooIcon :icon="Plus" class="text-[20px]" />
                </li>
                <li class="relative ml-4 flex size-9 cursor-pointer items-center justify-center rounded-full transition-shadow hover:shadow-sm" :class="search ? 'bg-primary text-on-accent' : 'bg-fill'">
                    <DooPopover :trigger="search ? 'manual' : 'hover'" :open="searchOpen || search !== ''" @update:open="onSearchOpen">
                        <span class="flex size-9 items-center justify-center"><DooIcon :icon="Search" class="text-[20px]" /></span>
                        <template #content>
                            <div class="p-2">
                                <DooInput ref="searchInput" v-model="search" class="w-[170px]!" :placeholder="$L('ID、名称、描述...')" clearable />
                            </div>
                        </template>
                    </DooPopover>
                </li>
                <li class="relative ml-4 flex size-9 cursor-pointer items-center justify-center rounded-full bg-fill transition-shadow hover:shadow-sm" @click="openChat">
                    <DooIcon :icon="MessagesSquare" class="text-[20px]" />
                    <DooBadge class="absolute -top-1.5 left-5 z-1" size="small" :count="unread" />
                </li>
                <li class="relative ml-4 flex size-9 cursor-pointer items-center justify-center rounded-full bg-fill transition-shadow hover:shadow-sm">
                    <DooDropdown placement="bottom-end" :items="menuItems" :max-height="windowState.height - 120" @command="command => onCommand(command as ProjectMenuCommand)">
                        <span class="flex size-9 items-center justify-center"><DooIcon :icon="Ellipsis" class="text-[20px]" /></span>
                    </DooDropdown>
                </li>
            </ul>
        </div>
        <DooAlert v-if="readonly" class="mb-2" :class="portrait ? 'mx-4' : 'mx-8'" type="info" show-icon>
            {{ $L('当前为负责人视角：你可查看项目和任务，并参与讨论，但不能编辑项目或任务。') }}
        </DooAlert>
        <div class="w-full flow-root" :class="portrait ? 'px-4' : 'px-8'">
            <div
                class="float-left mt-2 mb-[7px] max-h-[220px] overflow-auto leading-normal text-text-3 select-text"
                :class="portrait && (descExpanded ? 'break-all' : 'line-clamp-2 break-all')"
                @click="toggleDesc"
            >
                <MarkdownView v-if="project.desc" plain :text="project.desc" />
            </div>
            <div class="float-right my-[3px] flex items-end" :class="portrait ? 'justify-end' : 'ml-8'">
                <div v-if="completedCount > 0" class="mr-3.5 flex h-[30px] items-center opacity-90">
                    <DooCheckbox class="min-w-0 whitespace-nowrap" :model-value="parameter.completedTask" @update:model-value="toggleCompleted">{{ $L('显示已完成') }}</DooCheckbox>
                </div>
                <div class="mr-3.5 flex h-[30px] items-center opacity-90">
                    <FlowFilterDropdown v-model:open="filterOpen" :groups="filterGroups" :selected="filter" @change="onFilterChange" @clear="onFilterClear">
                        <span
                            class="flex h-7 max-w-[240px] cursor-pointer items-center justify-center overflow-hidden rounded border px-2 text-[13px] leading-[26px] whitespace-nowrap"
                            :class="triggerClass"
                            :style="triggerStyle"
                        >
                            <span class="min-w-0 truncate">{{ trigger.title }}</span>
                            <DooIcon v-if="flowFilterCount(filter) > 0" :icon="CircleX" solid class="-mr-0.5 ml-1 shrink-0 text-[15px] opacity-60 hover:opacity-100" @click.stop="onFilterClear()" />
                        </span>
                    </FlowFilterDropdown>
                </div>
                <TableGroupDropdown v-if="parameter.menuType === 'table'">
                    <button type="button" class="mr-2 flex h-[30px] w-6 cursor-pointer items-center justify-center text-[18px] text-text-2 hover:text-primary">
                        <DooIcon :icon="Funnel" />
                    </button>
                </TableGroupDropdown>
                <div class="relative flex h-[30px] items-center rounded-md bg-surface transition-shadow hover:shadow-md">
                    <div
                        class="absolute top-0 z-0 h-full w-1/3 rounded-md border border-primary bg-[color-mix(in_srgb,var(--color-primary)_10%,transparent)] transition-[left] duration-200"
                        :style="{left: `${viewIndex * 33.33}%`}"
                    />
                    <button
                        v-for="view in VIEWS"
                        :key="view.type"
                        type="button"
                        class="z-1 flex h-[30px] w-8 cursor-pointer items-center justify-center rounded-md text-[17px]"
                        :class="parameter.menuType === view.type ? 'text-primary' : 'text-text-2'"
                        @click="switchView(view.type)"
                    >
                        <DooIcon :icon="view.icon" />
                    </button>
                </div>
            </div>
        </div>
        <BoardView v-if="parameter.menuType === 'column'" :key="projectId" />
        <TableView v-else-if="parameter.menuType === 'table'" :key="projectId" />
        <ProjectGantt v-else :key="projectId" />
        <ProjectSettingDrawer v-bind="panelBind('setting')" :project="project" />
        <ProjectPermissionDrawer v-bind="panelBind('permissions')" :project-id="projectId" />
        <TaskTemplateDrawer v-bind="panelBind('task_template')" :project-id="projectId" />
        <TaskTagDrawer v-bind="panelBind('task_tag')" :project-id="projectId" />
        <ProjectFieldDrawer v-bind="panelBind('custom_field')" :project-id="projectId" />
        <WorkflowDrawer v-bind="panelBind('workflow')" :project-id="projectId" />
        <ProjectMemberModal v-bind="panelBind('user')" :project="project" />
        <ProjectInviteLinkModal v-bind="panelBind('invite')" :project-id="projectId" />
        <ProjectTransferModal v-bind="panelBind('transfer')" :project-id="projectId" />
        <ProjectLogDrawer v-bind="panelBind('log')" :project-id="projectId" />
        <TaskRecordsDrawer v-bind="panelBind('archived_task')" kind="archived" :project-id="projectId" />
        <TaskRecordsDrawer v-bind="panelBind('deleted_task')" kind="deleted" :project-id="projectId" />
    </div>
</template>
