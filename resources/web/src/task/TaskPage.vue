<script setup lang="ts">
/**
 * 窄屏任务详情页（/manage/task/:taskId，navActive 指定讨论 / 动态 / 流转）：和会话页一样在页面栈里推入，宽屏改用任务弹窗（见 TaskModal）
 * - 拉任务（含归档）、描述、附件、子任务，记浏览历史；本地还没有这个任务时先显示骨架屏；拉不到提示后返回
 * - 子任务换成所在主任务（原地替换）；任务被删除后返回由 TaskModal 统一处理（taskStore.viewing 清零时）
 * - 标题栏右侧是任务的更多菜单（只读时没有）
 * - 底部讨论栏（TaskDiscussBar）只在「讨论」页签显示，只读且还没有讨论的任务不显示
 * - 离开（返回、换成弹窗）时保存没保存的修改
 */
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from 'vue'
import {Ellipsis} from 'lucide-vue-next'
import {useRoute} from 'vue-router'
import {goBack, goForward} from '@/app/navigation'
import {$L} from '@/i18n'
import {NAV_ICON_CLASS} from '@/shell/mobile/nav'
import NavBar from '@/shell/mobile/NavBar.vue'
import {hasDiscussionEntry} from './detail/discussion'
import TaskDetail from './detail/TaskDetail.vue'
import TaskDiscussBar from './detail/TaskDiscussBar.vue'
import TaskSkeleton from './detail/TaskSkeleton.vue'
import TaskMenu from './TaskMenu.vue'
import {useTaskStore} from './store'
import {loadTaskView, markReceive, takeReceive, taskNavOf, warnTaskError} from './view'

// 层内的 useRoute() 是本层自己的路由
const route = useRoute()
const taskStore = useTaskStore()
const detail = useTemplateRef<InstanceType<typeof TaskDetail>>('detail')

const taskId = computed(() => Number(route.params['taskId']) || 0)
const task = computed(() => taskStore.find(taskId.value))
const nav = ref(taskNavOf(route.query['navActive']))
const loaded = ref(false)
const showBar = computed(() => !!task.value && loaded.value && nav.value === 'dialog' && hasDiscussionEntry(task.value))

watch(taskId, async id => {
    if (id <= 0) {
        return
    }
    loaded.value = !!task.value
    try {
        const data = await loadTaskView(id)
        if (id !== taskId.value) {
            return
        }
        if (data.parent_id > 0) {
            if (takeReceive(id)) {
                markReceive(data.parent_id)
            }
            goForward({name: 'manage-task', params: {taskId: data.parent_id}, query: route.query}, true)
            return
        }
        loaded.value = true
        if (takeReceive(id)) {
            await nextTick()
            detail.value?.openReceive()
        }
    } catch (error) {
        takeReceive(id)
        await warnTaskError(error)
        goBack()
    }
}, {immediate: true})

onBeforeUnmount(() => detail.value?.checkUpdate(true))
</script>

<template>
    <div class="flex h-full flex-col bg-surface">
        <NavBar :title="$L('任务详情')">
            <template #right>
                <TaskMenu
                    v-if="task && !task['department_readonly']"
                    :task
                    :colors="false"
                    :icon="Ellipsis"
                    :completed-icon="Ellipsis"
                    placement="bottom-end"
                    :class="[NAV_ICON_CLASS, '[&>*]:text-text-2']"
                />
            </template>
        </NavBar>
        <!-- 底部安全区：有讨论栏时由讨论栏留出 -->
        <div class="min-h-0 flex-1 overflow-auto overscroll-contain pr-5 pl-[15px]" :class="{'pb-[var(--safe-bottom)]': !showBar}">
            <TaskDetail v-if="task && loaded" ref="detail" v-model:nav="nav" :task sticky />
            <TaskSkeleton v-else-if="task" :task sticky />
            <div v-else class="flex h-40 items-center justify-center">
                <div class="h-3.5 w-1/2 rounded-sm bg-skeleton" />
            </div>
        </div>
        <TaskDiscussBar v-if="showBar && task" :task />
    </div>
</template>
