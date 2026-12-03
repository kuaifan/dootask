<script setup lang="ts">
/**
 * 项目与任务：项目 / 待办 / 已完成三个标签页（带数量），标签页第一次切到时才加载
 * - 任务标签页可按负责 / 协作筛选，换筛选后两个任务标签页和数量都重新取
 * - 点项目进入项目并通知资料卡一起关掉；点任务打开任务详情，弹窗保留
 */
import {ref, watch} from 'vue'
import {ChevronRight, ClipboardList, Folder, Layers, ListTodo} from 'lucide-vue-next'
import {toastApiError} from '@/api/feedback'
import {goForward} from '@/app/navigation'
import {formatDialogTime} from '@/dialog/list'
import {$L} from '@/i18n'
import {runCommand} from '@/shell/commands'
import TaskFlowTag from '@/task/TaskFlowTag.vue'
import {fetchWorkCounts, fetchWorkProjects, fetchWorkTasks, type WorkCounts, type WorkOwner, type WorkProject, type WorkTaskTab} from './api'
import {usePagedList} from './paged'

type Tab = 'projects' | WorkTaskTab

const {userid} = defineProps<{userid: number}>()

const open = defineModel<boolean>('open', {default: false})

const emit = defineEmits<{
    opened: []
}>()

const tab = ref<Tab>('projects')
const owner = ref<WorkOwner>('all')
const counts = ref<WorkCounts>({project: 0, todo: 0, done: 0})
const projects = usePagedList(page => fetchWorkProjects(userid, page))
const tasks = {
    todo: usePagedList(page => fetchWorkTasks(userid, 'todo', owner.value, page)),
    done: usePagedList(page => fetchWorkTasks(userid, 'done', owner.value, page)),
}

function role(owner: number): {text: string, class: string} {
    if (owner === 1) {
        return {text: $L('负责人'), class: 'bg-info-soft text-info-text'}
    }
    if (owner === 2) {
        return {text: $L('管理员'), class: 'bg-warning-soft text-warning-text'}
    }
    return {text: $L('成员'), class: 'bg-fill text-text-2'}
}
const BADGE = 'shrink-0 rounded-sm px-1.5 text-[12px] leading-[18px]'

async function loadCounts() {
    try {
        counts.value = await fetchWorkCounts(userid, owner.value)
    } catch (error) {
        toastApiError(error)
    }
}

function list(name: Tab) {
    return name === 'projects' ? projects : tasks[name]
}

watch(open, value => {
    if (value) {
        tab.value = 'projects'
        owner.value = 'all'
        tasks.todo.loaded = tasks.done.loaded = false
        void loadCounts()
        void projects.load()
    }
})

watch(tab, name => {
    if (!list(name).loaded) {
        void list(name).load()
    }
})

watch(owner, () => {
    void loadCounts()
    tasks.todo.loaded = tasks.done.loaded = false
    if (tab.value !== 'projects') {
        void tasks[tab.value].load()
    }
})

function enterProject(project: WorkProject) {
    goForward({name: 'manage-project', params: {projectId: project.id}})
    open.value = false
    emit('opened')
}
</script>

<template>
    <DooModal v-model:open="open" :title="$L('项目与任务')" :width="560">
        <div class="relative">
            <DooRadioGroup v-if="tab !== 'projects'" v-model="owner" class="absolute top-1 right-0 z-1" type="button" size="sm">
                <DooRadio value="all">{{ $L('全部') }}</DooRadio>
                <DooRadio value="1">{{ $L('负责') }}</DooRadio>
                <DooRadio value="0">{{ $L('协作') }}</DooRadio>
            </DooRadioGroup>
            <DooTabs v-model="tab">
                <DooTabPane name="projects" :label="$L('项目')" :count="counts.project">
                    <div class="h-[420px] overflow-auto pt-2">
                        <div v-if="projects.loading && projects.list.length === 0" class="flex justify-center py-10"><DooSpin /></div>
                        <div v-else-if="projects.list.length === 0" class="flex flex-col items-center gap-3 py-10 text-text-3">
                            <DooIcon class="text-[48px] text-text-4" :icon="Folder" />
                            <p>{{ $L('暂无项目') }}</p>
                        </div>
                        <template v-else>
                            <ul>
                                <li
                                    v-for="project in projects.list"
                                    :key="project.id"
                                    class="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-fill-hover"
                                    @click="enterProject(project)"
                                >
                                    <span class="flex size-9 shrink-0 items-center justify-center rounded-full bg-group-project text-on-accent">
                                        <DooIcon class="text-[18px]" :icon="Layers" />
                                    </span>
                                    <div class="min-w-0 flex-1">
                                        <div class="truncate text-text">{{ project.name }}</div>
                                        <div class="mt-1 flex items-center gap-2 text-[12px] text-text-3">
                                            <span :class="[BADGE, role(project.owner).class]">{{ role(project.owner).text }}</span>
                                            <span>{{ $L('任务 (*)/(*)', project.task_complete ?? 0, project.task_num ?? 0) }}</span>
                                        </div>
                                    </div>
                                    <DooIcon class="shrink-0 text-text-4" :icon="ChevronRight" />
                                </li>
                            </ul>
                            <div v-if="projects.hasMore" class="mt-3 flex justify-center">
                                <DooButton :loading="projects.loading" @click="projects.more()">{{ $L('加载更多') }}</DooButton>
                            </div>
                        </template>
                    </div>
                </DooTabPane>
                <DooTabPane
                    v-for="name in (['todo', 'done'] as const)"
                    :key="name"
                    :name="name"
                    :label="name === 'todo' ? $L('待办') : $L('已完成')"
                    :count="counts[name]"
                >
                    <div class="h-[420px] overflow-auto pt-2">
                        <div v-if="tasks[name].loading && tasks[name].list.length === 0" class="flex justify-center py-10"><DooSpin /></div>
                        <div v-else-if="tasks[name].list.length === 0" class="flex flex-col items-center gap-3 py-10 text-text-3">
                            <DooIcon class="text-[48px] text-text-4" :icon="ClipboardList" />
                            <p>{{ $L('暂无任务') }}</p>
                        </div>
                        <template v-else>
                            <ul>
                                <li
                                    v-for="task in tasks[name].list"
                                    :key="task.id"
                                    class="flex cursor-pointer items-center gap-3 rounded-lg p-2 hover:bg-fill-hover"
                                    @click="runCommand('task.open', task.id)"
                                >
                                    <span
                                        class="flex size-9 shrink-0 items-center justify-center rounded-full"
                                        :class="task.complete_at ? 'bg-fill text-text-3' : 'bg-group-task text-on-accent'"
                                    >
                                        <DooIcon class="text-[18px]" :icon="ListTodo" />
                                    </span>
                                    <div class="min-w-0 flex-1">
                                        <div class="truncate" :class="task.complete_at ? 'text-text-3 line-through' : 'text-text'">{{ task.name }}</div>
                                        <div class="mt-1 flex min-w-0 items-center gap-2 text-[12px] text-text-3">
                                            <TaskFlowTag v-if="task.flow_item_name" :name="task.flow_item_name" :status="task.flow_item_status" :color="task.flow_item_color" />
                                            <TaskFlowTag v-else-if="task.complete_at" :name="$L('已完成')" status="end" />
                                            <span :class="[BADGE, task.owner ? 'bg-info-soft text-info-text' : 'bg-fill text-text-2']">{{ task.owner ? $L('负责') : $L('协作') }}</span>
                                            <span v-if="task.project_name" class="min-w-0 truncate">{{ task.project_name }}</span>
                                            <span v-if="task.end_at" class="ml-auto shrink-0" :class="task.overdue && 'text-danger'">{{ formatDialogTime(task.end_at) }}</span>
                                        </div>
                                    </div>
                                    <DooIcon class="shrink-0 text-text-4" :icon="ChevronRight" />
                                </li>
                            </ul>
                            <div v-if="tasks[name].hasMore" class="mt-3 flex justify-center">
                                <DooButton :loading="tasks[name].loading" @click="tasks[name].more()">{{ $L('加载更多') }}</DooButton>
                            </div>
                        </template>
                    </div>
                </DooTabPane>
            </DooTabs>
        </div>
    </DooModal>
</template>
