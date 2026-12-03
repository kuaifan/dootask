<script setup lang="ts">
/**
 * 项目 → 列表两级选择（新建任务、移动 / 复制任务用）：v-model 为 [项目 ID, 列表 ID]，选中列表才更新、发 change
 *
 * <ProjectColumnSelect v-model="target" />
 * <ProjectColumnSelect v-model="target" plain />   触发元素为一行文字（新建任务弹窗顶部）
 *
 * - 宽屏在下方弹出两栏（左项目、右该项目的列表，鼠标移到项目上即显示它的列表），顶部可搜索项目；窄屏从底部弹出，先选项目再选列表
 * - 项目、列表取自本地缓存；搜索时同时按名称向服务器查（停顿 300ms，同一关键词只查一次），项目没缓存列表时现取
 * - 键盘：上下移动、右键进列表、左键回项目、回车选中
 */
import {computed, nextTick, ref, useTemplateRef, watch} from 'vue'
import {Check, ChevronDown, ChevronRight, LoaderCircle, Search} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {useColumnStore, type ProjectColumn} from '@/project/columns'
import {sortProjects, writableProjects} from '@/project/list'
import {useProjectStore} from '@/project/store'
import {inputBoxClass, INPUT_SIZES} from '@/ui/input'
import {useNarrow} from '@/ui/viewport'

// 两个根节点（桌面浮层 / 手机底部面板），class 等透传给浮层的触发元素
defineOptions({inheritAttrs: false})

const SEARCH_DELAY = 300

const {plain, placeholder} = defineProps<{
    plain?: boolean
    placeholder?: string
}>()

const model = defineModel<[number, number] | number[]>({default: () => []})

const emit = defineEmits<{
    change: [value: [number, number]]
}>()

const projectStore = useProjectStore()
const columnStore = useColumnStore()
const narrow = useNarrow()
const projectList = useTemplateRef<HTMLElement>('projectList')
const searchInput = useTemplateRef<{focus(): void}>('searchInput')

const open = ref(false)
const query = ref('')
const searching = ref(false)
/** 宽屏右栏 / 窄屏第二步显示的项目 */
const activeProject = ref(0)
/** 键盘停在哪一项（项目栏或列表栏） */
const activeColumn = ref(0)
const focusSide = ref<'project' | 'column'>('project')
/** 窄屏：先选项目再选列表 */
const step = ref<'project' | 'column'>('project')
const loadingProjects = ref(new Set<number>())
const searched = new Set<string>()
let searchTimer: ReturnType<typeof setTimeout> | undefined

const placeholderText = computed(() => placeholder || $L('请选择项目'))
const projects = computed(() => {
    const key = query.value.trim().toLowerCase()
    const list = key ? projectStore.projects.filter(item => item.name.toLowerCase().includes(key)) : projectStore.projects
    return sortProjects(writableProjects(list))
})
const columns = computed(() => columnStore.ofProject(activeProject.value))
const columnsLoading = computed(() => loadingProjects.value.has(activeProject.value))
const text = computed(() => {
    const [projectId, columnId] = model.value
    const project = projectStore.find(projectId ?? 0)
    const column = columnStore.columns.find(item => item.id === columnId)
    return project && column ? `${project.name} / ${column.name}` : ''
})
const sheetTitle = computed(() => step.value === 'column' ? projectStore.find(activeProject.value)?.name ?? '' : placeholderText.value)

// 当前项目的列表没缓存时取一下，框里才能显示「项目 / 列表」
watch(() => model.value[0], projectId => {
    if (projectId) {
        loadColumns(projectId)
    }
}, {immediate: true})

function isCurrent(column: ProjectColumn) {
    return column.project_id === model.value[0] && column.id === model.value[1]
}

function loadColumns(projectId: number) {
    if (columnStore.ofProject(projectId).length > 0 || loadingProjects.value.has(projectId)) {
        return
    }
    loadingProjects.value.add(projectId)
    columnStore.load(projectId).catch(error => console.warn('[task]', error)).finally(() => {
        loadingProjects.value.delete(projectId)
    })
}

function showColumns(projectId: number) {
    if (activeProject.value !== projectId) {
        activeProject.value = projectId
        activeColumn.value = 0
    }
    if (projectId) {
        loadColumns(projectId)
    }
}

function show() {
    if (open.value) {
        return
    }
    query.value = ''
    step.value = 'project'
    focusSide.value = 'project'
    open.value = true
    showColumns(model.value[0] ?? 0)
    void nextTick(() => {
        projectList.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({block: 'nearest'})
        // 窄屏不自动聚焦搜索框，免得弹出软键盘
        if (!narrow.value) {
            searchInput.value?.focus()
        }
    })
}

function close() {
    open.value = false
}

function toggle() {
    if (open.value) {
        close()
    } else {
        show()
    }
}

function pickProject(projectId: number) {
    showColumns(projectId)
    if (narrow.value) {
        step.value = 'column'
    }
}

function pickColumn(column: ProjectColumn) {
    close()
    if (isCurrent(column)) {
        return
    }
    const value: [number, number] = [column.project_id, column.id]
    model.value = value
    emit('change', value)
}

function onQuery(value: string | number) {
    query.value = String(value)
    const key = query.value.trim()
    clearTimeout(searchTimer)
    if (!key || searched.has(key)) {
        return
    }
    searchTimer = setTimeout(() => {
        searched.add(key)
        searching.value = true
        projectStore.load({keys: {name: key}}).catch(error => console.warn('[task]', error)).finally(() => {
            searching.value = false
        })
    }, SEARCH_DELAY)
}

function onTriggerKeydown(event: KeyboardEvent) {
    if (['Enter', ' ', 'ArrowDown'].includes(event.key) && !open.value) {
        event.preventDefault()
        event.stopPropagation()
        show()
    }
}

function move<T extends {id: number}>(list: readonly T[], current: number, delta: number): T | undefined {
    if (list.length === 0) {
        return undefined
    }
    const index = list.findIndex(item => item.id === current)
    return list[index < 0 ? (delta > 0 ? 0 : list.length - 1) : (index + delta + list.length) % list.length]
}

function onPanelKeydown(event: KeyboardEvent) {
    const key = event.key
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(key) || event.isComposing) {
        return
    }
    event.preventDefault()
    if (key === 'ArrowLeft') {
        focusSide.value = 'project'
        return
    }
    if (key === 'ArrowRight') {
        if (columns.value.length > 0) {
            focusSide.value = 'column'
            activeColumn.value ||= columns.value[0]!.id
        }
        return
    }
    if (key === 'Enter') {
        const column = focusSide.value === 'column' ? columns.value.find(item => item.id === activeColumn.value) : undefined
        if (column) {
            pickColumn(column)
        } else if (activeProject.value && columns.value.length > 0) {
            focusSide.value = 'column'
            activeColumn.value = columns.value[0]!.id
        }
        return
    }
    const delta = key === 'ArrowDown' ? 1 : -1
    if (focusSide.value === 'column') {
        activeColumn.value = move(columns.value, activeColumn.value, delta)?.id ?? 0
    } else {
        const project = move(projects.value, activeProject.value, delta)
        if (project) {
            showColumns(project.id)
            void nextTick(() => projectList.value?.querySelector('[data-active]')?.scrollIntoView({block: 'nearest'}))
        }
    }
}

const optionClass = (active: boolean, selected: boolean) => [
    'flex cursor-pointer items-center whitespace-nowrap select-none',
    narrow.value
        ? 'min-h-12 gap-2.5 rounded-[10px] px-3 text-[16px] active:bg-fill [-webkit-tap-highlight-color:transparent]'
        : ['h-[34px] gap-2 rounded-[6px] px-2.5 text-[14px] touch:h-11 touch:text-[16px] touch:active:bg-fill', active && 'bg-fill'],
    selected ? 'font-medium text-primary-text' : 'text-text',
]
</script>

<template>
    <DooPopover
        v-bind="$attrs"
        trigger="manual"
        placement="bottom-start"
        :offset="4"
        :open="open && !narrow"
        :block="!plain"
        :class="plain ? 'max-w-full min-w-0' : 'w-full min-w-0'"
        @update:open="value => value || close()"
    >
        <div
            v-if="plain"
            role="combobox"
            aria-haspopup="dialog"
            :aria-expanded="open"
            tabindex="0"
            class="inline-flex h-8 max-w-full cursor-pointer items-center gap-1 text-[15px] text-text outline-none select-none"
            @click="toggle"
            @keydown="onTriggerKeydown"
        >
            <span class="min-w-0 truncate" :class="!text && 'text-input-placeholder'">{{ text || placeholderText }}</span>
            <DooIcon v-if="text" :icon="ChevronDown" class="shrink-0 text-[16px] text-text-3 transition-transform duration-200 motion-reduce:transition-none" :class="open && 'rotate-180'" />
        </div>
        <div v-else class="flex w-full" :class="INPUT_SIZES.default">
            <div
                role="combobox"
                aria-haspopup="dialog"
                :aria-expanded="open"
                tabindex="0"
                class="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 outline-none select-none"
                :class="inputBoxClass({focused: open})"
                @click="toggle"
                @keydown="onTriggerKeydown"
            >
                <span class="min-w-0 flex-1 truncate" :class="!text && 'text-input-placeholder'">{{ text || placeholderText }}</span>
                <DooIcon :icon="ChevronDown" class="shrink-0 text-[16px] text-text-3 transition-transform duration-200 motion-reduce:transition-none touch:text-[18px]" :class="open && 'rotate-180'" />
            </div>
        </div>
        <template #content>
            <div class="flex flex-col" @keydown="onPanelKeydown">
                <div class="px-2 pt-2 pb-1">
                    <DooInput ref="searchInput" :model-value="query" type="search" size="small" :placeholder="$L('搜索项目')" clearable @update:model-value="onQuery">
                        <template #prefix><DooIcon :icon="Search" /></template>
                    </DooInput>
                </div>
                <div class="flex h-[280px]">
                    <div ref="projectList" role="listbox" :aria-label="$L('项目')" class="w-[220px] overflow-y-auto overscroll-contain p-1">
                        <div
                            v-for="project in projects"
                            :key="project.id"
                            role="option"
                            :aria-selected="project.id === model[0]"
                            :data-active="project.id === activeProject || undefined"
                            :class="optionClass(project.id === activeProject && focusSide === 'project', project.id === model[0])"
                            @mousedown.prevent
                            @mouseenter="showColumns(project.id)"
                            @click="pickProject(project.id)"
                        >
                            <span class="min-w-0 flex-1 truncate">{{ project.name }}</span>
                            <DooIcon :icon="ChevronRight" class="shrink-0 text-[14px] text-text-3" />
                        </div>
                        <div v-if="searching" class="flex justify-center py-3"><DooIcon :icon="LoaderCircle" class="animate-spin text-[16px] text-text-3" /></div>
                        <div v-else-if="projects.length === 0" class="py-3 text-center text-[13px] text-text-3">{{ $L('暂无数据') }}</div>
                    </div>
                    <div role="listbox" :aria-label="$L('列表')" class="w-[220px] overflow-y-auto overscroll-contain border-l border-separator p-1">
                        <template v-if="activeProject">
                            <div
                                v-for="column in columns"
                                :key="column.id"
                                role="option"
                                :aria-selected="isCurrent(column)"
                                :class="optionClass(column.id === activeColumn && focusSide === 'column', isCurrent(column))"
                                @mousedown.prevent
                                @mouseenter="activeColumn = column.id; focusSide = 'column'"
                                @click="pickColumn(column)"
                            >
                                <span class="min-w-0 flex-1 truncate">{{ column.name }}</span>
                                <DooIcon v-if="isCurrent(column)" :icon="Check" class="shrink-0 text-[16px] text-primary-text touch:text-[18px]" />
                            </div>
                            <div v-if="columnsLoading" class="flex justify-center py-3"><DooIcon :icon="LoaderCircle" class="animate-spin text-[16px] text-text-3" /></div>
                            <div v-else-if="columns.length === 0" class="py-3 text-center text-[13px] text-text-3">{{ $L('暂无列表') }}</div>
                        </template>
                    </div>
                </div>
            </div>
        </template>
    </DooPopover>
    <DooSheet :open="open && narrow" :title="sheetTitle" @update:open="value => value || close()">
        <template v-if="step === 'column'" #action>
            <span @click="step = 'project'">{{ $L('返回') }}</span>
        </template>
        <template v-if="step === 'project'" #header>
            <div class="px-4 pb-2">
                <DooInput :model-value="query" type="search" :placeholder="$L('搜索项目')" clearable @update:model-value="onQuery">
                    <template #prefix><DooIcon :icon="Search" /></template>
                </DooInput>
            </div>
        </template>
        <div class="px-2 pb-2">
            <template v-if="step === 'project'">
                <div
                    v-for="project in projects"
                    :key="project.id"
                    role="option"
                    :aria-selected="project.id === model[0]"
                    :class="optionClass(false, project.id === model[0])"
                    @click="pickProject(project.id)"
                >
                    <span class="min-w-0 flex-1 truncate">{{ project.name }}</span>
                    <DooIcon :icon="ChevronRight" class="shrink-0 text-[18px] text-text-3" />
                </div>
                <div v-if="searching" class="flex justify-center py-4"><DooIcon :icon="LoaderCircle" class="animate-spin text-[18px] text-text-3" /></div>
                <div v-else-if="projects.length === 0" class="py-4 text-center text-[14px] text-text-3">{{ $L('暂无数据') }}</div>
            </template>
            <template v-else>
                <div
                    v-for="column in columns"
                    :key="column.id"
                    role="option"
                    :aria-selected="isCurrent(column)"
                    :class="optionClass(false, isCurrent(column))"
                    @click="pickColumn(column)"
                >
                    <span class="min-w-0 flex-1 truncate">{{ column.name }}</span>
                    <DooIcon v-if="isCurrent(column)" :icon="Check" class="shrink-0 text-[20px] text-primary-text" />
                </div>
                <div v-if="columnsLoading" class="flex justify-center py-4"><DooIcon :icon="LoaderCircle" class="animate-spin text-[18px] text-text-3" /></div>
                <div v-else-if="columns.length === 0" class="py-4 text-center text-[14px] text-text-3">{{ $L('暂无列表') }}</div>
            </template>
        </div>
    </DooSheet>
</template>
