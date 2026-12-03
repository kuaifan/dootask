<script setup lang="ts">
/**
 * 桌面侧栏：用户菜单、导航、项目列表（共用一个滚动区）、项目搜索、新建按钮组
 * - 导航吸顶：留给项目列表的高度不少于滚动区的 STICKY_MIN_RATIO 时吸顶，项目列表从下面滚过；否则整个侧栏一起滚
 * - 宽度可拖动 200–420，存 localStorage
 * - 搜索框：有搜索词，或（项目超过 20 个 / 列表溢出）且窗口高于 600 时出现；按名称、描述本地过滤
 * - 负责人视角开启时项目分「我的项目 / 负责人视角」，打开某个项目时切到它所在的 Tab
 * - Electron 主窗口隐藏系统标题栏时，mac 红绿灯在侧栏顶上，用户菜单往下让一点；用户菜单上方的空白处拖动窗口
 */
import {computed, ref, useTemplateRef, watch} from 'vue'
import {useRoute} from 'vue-router'
import {useElementSize, useLocalStorage, useWindowSize} from '@vueuse/core'
import {ChevronDown, Plus, Search} from 'lucide-vue-next'
import {$L} from '@/i18n'
import {mainTitleBar} from '@/app/title-bar'
import {useMicroAppStore} from '@/microapp/store'
import {modKey} from '@/platform/env'
import {filterProjects, sortProjects} from '@/project/list'
import {ownerTabOf, useOwnerTabs} from '@/project/owner-tabs'
import OwnerTabs from '@/project/OwnerTabs.vue'
import {useProjectStore} from '@/project/store'
import type DooScrollbar from '@/ui/DooScrollbar.vue'
import type {DropdownOption} from '@/ui/dropdown'
import {runCommand, type VoidCommand} from '../commands'
import ProjectList from './ProjectList.vue'
import SideNav from './SideNav.vue'
import UserMenu from './UserMenu.vue'

const WIDTH_MIN = 200
const WIDTH_MAX = 420
/** 项目超过这么多个时显示搜索框 */
const SEARCH_THRESHOLD = 20
/** 窗口不高于这么多时不显示搜索框（没有搜索词时） */
const SEARCH_MIN_HEIGHT = 600
/** 导航吸顶后留给项目列表的高度至少占滚动区的比例 */
const STICKY_MIN_RATIO = 0.6

const route = useRoute()
const projectStore = useProjectStore()
const microApps = useMicroAppStore()
const {height} = useWindowSize()
const scroller = useTemplateRef<InstanceType<typeof DooScrollbar>>('scroller')
const nav = useTemplateRef<InstanceType<typeof SideNav>>('nav')
const {height: viewHeight} = useElementSize(() => scroller.value?.scrollElement)
const {height: navHeight} = useElementSize(() => nav.value?.$el as HTMLElement | undefined, undefined, {box: 'border-box'})
const navSticky = computed(() => viewHeight.value - navHeight.value >= viewHeight.value * STICKY_MIN_RATIO)

const storedWidth = useLocalStorage('manage.menuWidth', 255)
const width = computed({
    get: () => Math.min(WIDTH_MAX, Math.max(WIDTH_MIN, Number(storedWidth.value) || 255)),
    set: value => {
        storedWidth.value = value
    },
})
const resizing = ref(false)

const keyword = ref('')
const searching = ref(false)
const overflow = computed(() => !!scroller.value?.overflowY)

const {tab: ownerTab, visible: ownerTabsVisible, tabs: ownerTabs, projects} = useOwnerTabs(() => sortProjects(filterProjects(projectStore.projects, keyword.value)))

const routeProject = computed(() => route.name === 'manage-project' ? projectStore.find(Number(route.params['projectId'])) : undefined)

watch([ownerTabsVisible, () => routeProject.value?.id], ([visible]) => {
    if (visible && routeProject.value) {
        ownerTab.value = ownerTabOf(routeProject.value)
    }
}, {immediate: true})

const showSearch = computed(() => !!keyword.value || ((overflow.value || projectStore.total > SEARCH_THRESHOLD) && height.value > SEARCH_MIN_HEIGHT))

const addMenu = computed<DropdownOption[]>(() => [
    ...(microApps.assistantVisible ? [{label: $L('AI 助手'), hint: `${modKey}+I`, command: 'ai.open'}] : []),
    {label: $L('新建任务'), hint: `${modKey}+K`, command: 'task.add'},
    {label: $L('新建项目'), hint: `${modKey}+B`, command: 'project.add'},
    {label: $L('创建群组'), hint: `${modKey}+U`, command: 'group.create'},
    {label: $L('新会议'), hint: `${modKey}+J`, command: 'meeting.create'},
    {label: $L('加入会议'), command: 'meeting.join'},
])

function onAdd(command: DropdownOption['command']) {
    runCommand(command as VoidCommand)
}
</script>

<template>
    <aside
        class="relative flex h-full shrink-0 grow-0 flex-col items-center bg-sidebar-bg pb-(--safe-bottom)"
        :class="[mainTitleBar ? 'pt-5' : 'pt-(--safe-top)', !resizing && 'transition-all duration-200']"
        :style="{width: `${width}px`}"
    >
        <!-- 拖动区盖住用户菜单上方的空白（侧栏 pt-5 + 用户菜单 mt-[27px]） -->
        <div v-if="mainTitleBar" class="titlebar-drag absolute inset-x-0 top-0 h-[47px]" />
        <UserMenu />
        <DooScrollbar ref="scroller" class="mt-4 w-full flex-1" content-class="flex min-h-full flex-col">
            <SideNav ref="nav" :sticky="navSticky">
                <OwnerTabs v-if="ownerTabsVisible" v-model="ownerTab" :tabs="ownerTabs" />
            </SideNav>
            <ProjectList :projects="projects" :keyword="keyword" @searching="searching = $event" />
        </DooScrollbar>
        <div v-if="showSearch" class="mt-2 -mb-0.5 flex w-[80%] items-center justify-center overflow-hidden rounded-[12px] bg-surface px-1.5">
            <div class="-mr-1.5 flex size-8 shrink-0 items-center justify-center text-[16px] text-text-3">
                <DooSpin v-if="searching" class="*:text-[14px]" />
                <DooIcon v-else :icon="Search" />
            </div>
            <DooInput
                v-model="keyword"
                class="flex-1 px-2"
                type="search"
                plain
                clearable
                :placeholder="$L('共(*)个项目，搜索...', projectStore.total || projectStore.projects.length)"
            />
        </div>
        <DooButtonGroup class="mt-4 mb-5 flex w-[80%] items-center" size="large">
            <DooButton class="flex-1" type="primary" :icon="Plus" @click="runCommand('task.add')">{{ $L('新建任务') }}</DooButton>
            <DooDropdown :items="addMenu" @command="onAdd">
                <DooButton class="w-8" type="primary" :icon="ChevronDown" />
            </DooDropdown>
        </DooButtonGroup>
        <DooResizeLine
            v-model="width"
            class="absolute top-0 right-[-3px] bottom-0 z-3 w-1.5"
            :min="WIDTH_MIN"
            :max="WIDTH_MAX"
            @resizing="resizing = $event"
        />
    </aside>
</template>
