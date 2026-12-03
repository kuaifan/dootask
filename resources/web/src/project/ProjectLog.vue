<script setup lang="ts">
/**
 * 项目 / 任务动态：按日期分组，每组里按操作人画一条时间线（头像压在线上，下面是这个人的操作）
 * - 改动内容：标签、链接（内置窗口打开）、人员头像（点开资料）、改前 => 改后的值（三个以上用逗号）
 * - 任务动态里的工作流变更可「重置」回去；关联子任务交给使用方定位（emit subtask），关联任务直接打开
 * - 分页「加载更多」；没有动态时点一下重新拉；reload() 供外面的刷新按钮调用，加载状态 emit loading
 */
import {onMounted, ref, watch} from 'vue'
import {LoaderCircle, UserStar} from 'lucide-vue-next'
import {get} from '@/api/client'
import {openWindow} from '@/app/open'
import {$L} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import {serverNow} from '@/system/server-time'
import {resetTaskFromLog} from '@/task/actions'
import TaskTags from '@/task/TaskTags.vue'
import {dialog} from '@/ui/dialog'
import UserAvatar from '@/user/UserAvatar.vue'
import UserName from '@/user/UserName.vue'
import {groupLogs, logChanges, logResetFlow, logSubtask, type LogDay, type ProjectLog, type ProjectLogRecord} from './logs'

const PAGE_SIZE = 20

const {projectId = 0, taskId = 0, title = false, spinner = true} = defineProps<{
    projectId?: number
    taskId?: number
    /** 显示「项目动态」标题（抽屉里） */
    title?: boolean
    /** 加载中在列表里转圈（外面有刷新按钮转圈时关掉） */
    spinner?: boolean
}>()

const emit = defineEmits<{
    loading: [loading: boolean]
    subtask: [subtask: NonNullable<ProjectLogRecord['subtask']>]
}>()

const days = ref<LogDay[]>([])
const page = ref(1)
const hasMore = ref(false)
const total = ref(-1)
const loading = ref(0)
let requestKey = 0

watch(loading, value => emit('loading', value > 0))
watch(() => [projectId, taskId], () => {
    days.value = []
    void load(true)
})
onMounted(() => void load(true))

interface LogPage {
    data: ProjectLog[]
    current_page: number
    last_page: number
    total: number
}

async function load(reset = false) {
    if (reset) {
        page.value = 1
    }
    const key = ++requestKey
    loading.value++
    try {
        const {data} = await get<LogPage>('project/log/lists', {project_id: projectId, task_id: taskId, page: page.value, pagesize: PAGE_SIZE})
        if (key !== requestKey) {
            return
        }
        days.value = groupLogs(reset ? [] : days.value, data.data)
        hasMore.value = data.current_page < data.last_page
        total.value = data.total
    } catch {
        if (key === requestKey) {
            days.value = []
            hasMore.value = false
            total.value = 0
        }
    } finally {
        loading.value--
    }
}

function more() {
    if (hasMore.value) {
        hasMore.value = false
        page.value++
        void load()
    }
}

function dayText(day: LogDay) {
    return serverNow().format('MM-DD') === day.ymd ? `${day.ymd} ${$L('今天')}` : day.key
}

function openLink(event: MouseEvent, logId: number, link: {title: string, url: string}) {
    event.preventDefault()
    openWindow(apiUrl(`../${link.url}`), {name: `project-log-${logId}`, title: $L(link.title)})
}

function openUser(userid: number | string) {
    runCommand('user.open', Number(userid))
}

function reset(log: ProjectLog, name: string) {
    void dialog.confirm({
        okType: 'warning',
        content: $L('确定重置为【(*)】吗？', name),
        onOk: async () => {
            const msg = await resetTaskFromLog(log.id)
            void load(true)
            return msg
        },
    })
}

defineExpose({reload: () => load(true)})
</script>

<template>
    <div>
        <div v-if="title" class="mb-6 text-[20px] leading-none font-medium text-text">{{ $L('项目动态') }}</div>
        <ul class="px-3 pt-2 break-all">
            <li v-for="day in days" :key="day.key" class="not-last:pb-2.5">
                <div class="pb-3.5 text-text-4">{{ dayText(day) }}</div>
                <div class="mx-1 mt-1">
                    <!-- 时间线：左侧竖线串起每个操作人，最后一个不画 -->
                    <div
                        v-for="user in day.users"
                        :key="user.userid"
                        class="relative pb-2 before:absolute before:inset-y-0 before:left-1.5 before:border-l before:border-separator last:pb-0 last:before:hidden"
                    >
                        <div class="relative -ml-[3px] mb-1 flex h-[18px] items-center gap-1.5">
                            <template v-if="user.userid">
                                <UserAvatar :userid="user.userid" :size="18" />
                                <UserName :userid="user.userid" class="truncate text-[13px]" />
                            </template>
                            <template v-else>
                                <span class="flex size-[18px] items-center justify-center rounded-full bg-primary text-[12px] text-on-accent">
                                    <DooIcon :icon="UserStar" />
                                </span>
                                <span class="text-[13px] text-text-3">{{ $L('系统') }}</span>
                            </template>
                        </div>
                        <div class="pl-5">
                            <div v-for="log in user.logs" :key="log.id" class="not-last:pb-1.5">
                                <div class="relative py-1 pl-3 [&>*]:pr-1.5 [&>*]:break-words">
                                    <span class="inline-block text-text-2">
                                        <span>{{ log.detail }}</span>
                                        <template v-if="logChanges(log.record).length > 0">
                                            <span>: </span>
                                            <template v-for="(change, index) in logChanges(log.record)" :key="index">
                                                <span v-if="index > 0">{{ logChanges(log.record).length > 2 ? ', ' : ' => ' }}</span>
                                                <TaskTags v-if="change.type === 'tags'" class="inline-flex gap-1.5 align-middle [&>li]:h-5 [&>li]:px-2 [&>li]:text-[12px]" :tags="change.data" />
                                                <a v-else-if="change.type === 'link'" :href="apiUrl(`../${change.data.url}`)" class="text-link" @click="openLink($event, log.id, change.data)">{{ $L(change.data.title) }}</a>
                                                <span v-else-if="change.type === 'user'" class="inline-flex flex-wrap gap-1 align-top">
                                                    <template v-for="userid in change.data" :key="userid">
                                                        <UserAvatar v-if="/^\d+$/.test(String(userid))" class="cursor-pointer" :userid="Number(userid)" :size="18" @click="openUser(userid)" />
                                                        <span v-else>{{ userid }}</span>
                                                    </template>
                                                </span>
                                                <span v-else class="hover:border-b hover:border-dotted hover:border-border-hover">{{ change.data || '-' }}</span>
                                            </template>
                                        </template>
                                    </span>
                                    <span v-if="taskId > 0 && logResetFlow(log.record)">
                                        <DooButton size="small" class="text-[12px]" @click="reset(log, logResetFlow(log.record))">{{ $L('重置') }}</DooButton>
                                    </span>
                                    <span class="text-[12px] text-text-4">{{ log.time.ymd }} {{ log.time.segment }} {{ log.time.hi }}</span>
                                </div>
                                <div v-if="log.project_task" class="ml-3 flex pb-1">
                                    <em class="h-[18px] max-w-full cursor-pointer truncate text-[12px] leading-[18px] text-text-3 not-italic opacity-60 hover:text-primary hover:opacity-100" @click="runCommand('task.open', log.project_task.id)">{{ $L('关联任务') }}: {{ log.project_task.name }}</em>
                                </div>
                                <div v-if="logSubtask(log.record)" class="ml-3 flex pb-1">
                                    <em class="h-[18px] max-w-full cursor-pointer truncate text-[12px] leading-[18px] text-text-3 not-italic opacity-60 hover:text-primary hover:opacity-100" @click="emit('subtask', logSubtask(log.record)!)">{{ $L('关联子任务') }}: {{ logSubtask(log.record)!.name }}</em>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </li>
            <li v-if="loading > 0 && spinner" class="flex h-[22px] items-center"><DooIcon :icon="LoaderCircle" class="animate-spin text-text-3" /></li>
            <li v-else-if="hasMore" class="h-[22px] cursor-pointer leading-[22px] hover:text-link" @click="more">{{ $L('加载更多') }}</li>
            <li v-else-if="total === 0" class="flex min-h-24 cursor-pointer items-center justify-center text-text-3" @click="load(true)">{{ $L('没有任何动态') }}</li>
        </ul>
    </div>
</template>
