<script setup lang="ts">
/**
 * 任务详情弹窗（宽屏）：居中、宽 90%；有右侧讨论栏时最宽 1200，详情和讨论栏各自滚动，没有时最宽 700、整个弹窗滚动（点讨论入口栏展开右栏，见 hasDiscussionColumn）；窄屏改进任务页（TaskPage，和会话页同在页面栈里）
 * - 命令：task.open 打开（⌘ / Ctrl + 点击时改开独立窗口；子任务打开所在主任务；已开着时移到最上层；App 共享 WebView 里有原生任务页时交给原生页，子任务由原生页定位）、task.receive 打开并弹出领取、task.save 保存（Ctrl+S）
 * - 打开时拉任务（含归档）、描述、附件、子任务，记浏览历史；本地还没有这个任务时先显示骨架屏
 * - 关闭前保存没保存的修改（标题、描述、子任务名、正在输入的新子任务）
 * - taskStore.viewing 是正在查看的任务：宽屏为弹窗里的任务，窄屏为当前任务页的任务；转屏时弹窗和任务页互换，宽屏下进任务页地址（改地址栏等）也换成弹窗
 */
import {computed, nextTick, onScopeDispose, ref, useTemplateRef, watch} from 'vue'
import {goBack, goForward} from '@/app/navigation'
import {isNewWindowClick} from '@/app/new-window-click'
import {router} from '@/app/router'
import {windowState} from '@/app/window-state'
import {openNativeTask} from '@/shared-webview/task-session'
import {registerCommand} from '@/shell/commands'
import type DooModal from '@/ui/DooModal.vue'
import {hasDiscussionColumn} from './detail/discussion'
import TaskDetail from './detail/TaskDetail.vue'
import type {TaskNav} from './detail/TaskDialogColumn.vue'
import TaskSkeleton from './detail/TaskSkeleton.vue'
import {useTaskStore} from './store'
import {loadTaskView, markReceive, openTaskWindow, takeReceive, taskNavOf, warnTaskError} from './view'

const taskStore = useTaskStore()
const modal = useTemplateRef<InstanceType<typeof DooModal>>('modal')
const detail = useTemplateRef<InstanceType<typeof TaskDetail>>('detail')

const nav = ref<TaskNav>('dialog')
let requestKey = 0

const open = computed({
    get: () => taskStore.viewing > 0 && windowState.landscape,
    set: value => {
        if (!value) {
            taskStore.viewing = 0
        }
    },
})
/** 显示中的任务：关闭后保留到弹窗收起（内容随弹窗卸载），免得关闭动画里内容先被清空 */
const shownId = ref(0)
watch(open, value => {
    if (value) {
        shownId.value = taskStore.viewing
    }
}, {immediate: true})
watch(() => taskStore.viewing, id => {
    if (id > 0 && open.value) {
        shownId.value = id
    }
})
const task = computed(() => shownId.value ? taskStore.find(shownId.value) : undefined)
const loaded = ref(false)
const column = computed(() => !!task.value && hasDiscussionColumn(task.value, true))

// ==================== 窄屏任务页 ====================

const taskRoute = computed(() => {
    const current = router.currentRoute.value
    return current.name === 'manage-task' ? current : null
})

function openTaskPage(id: number) {
    const navActive = router.currentRoute.value.query['navActive']
    if (taskRoute.value && Number(taskRoute.value.params['taskId']) === id) {
        return
    }
    goForward({name: 'manage-task', params: {taskId: id}, query: navActive ? {navActive} : {}})
}

/** 宽屏时任务页换成弹窗 */
function pageToModal(current: NonNullable<typeof taskRoute.value>) {
    const id = Number(current.params['taskId']) || 0
    goBack()
    void openTask(id)
}

// 窄屏：正在查看的就是当前任务页的任务（推入会话页等其他页面时为 0）；宽屏：直接进任务页地址（打开、改地址栏）时换成弹窗
watch(taskRoute, current => {
    if (windowState.portrait) {
        taskStore.viewing = current ? Number(current.params['taskId']) || 0 : 0
    } else if (current) {
        pageToModal(current)
    }
}, {immediate: true})

// 窄屏任务页上任务被移除（删除、强制关闭）：返回
watch(() => taskStore.viewing, id => {
    if (id === 0 && windowState.portrait && taskRoute.value) {
        goBack()
    }
})

// 转屏：宽屏时任务页换成弹窗，窄屏时弹窗换成任务页
watch(() => windowState.portrait, portrait => {
    if (portrait) {
        const id = taskStore.viewing
        if (id > 0 && !taskRoute.value) {
            detail.value?.checkUpdate(true)
            requestKey++
            openTaskPage(id)
        }
        return
    }
    if (taskRoute.value) {
        pageToModal(taskRoute.value)
    }
})

// ==================== 弹窗 ====================

async function openTask(id: number) {
    if (id <= 0) {
        return
    }
    const local = taskStore.find(id)
    if (local && local.parent_id > 0) {
        if (takeReceive(id)) {
            markReceive(local.parent_id)
        }
        return openTask(local.parent_id)
    }
    if (windowState.portrait) {
        openTaskPage(id)
        return
    }
    if (taskStore.viewing > 0) {
        modal.value?.moveTop()
        if (taskStore.viewing !== id) {
            detail.value?.checkUpdate(true)
        }
    }
    nav.value = taskNavOf(router.currentRoute.value.query['navActive'])
    loaded.value = !!local
    taskStore.viewing = id
    const key = ++requestKey
    try {
        const data = await loadTaskView(id)
        if (key !== requestKey) {
            return
        }
        if (data.parent_id > 0) {
            if (takeReceive(id)) {
                markReceive(data.parent_id)
            }
            await openTask(data.parent_id)
            return
        }
        loaded.value = true
        if (takeReceive(id)) {
            await nextTick()
            detail.value?.openReceive()
        }
    } catch (error) {
        if (key !== requestKey) {
            return
        }
        takeReceive(id)
        await warnTaskError(error)
        if (key === requestKey) {
            taskStore.viewing = 0
        }
    }
}

function beforeClose() {
    detail.value?.checkUpdate(true)
    requestKey++
}

function openInWindow() {
    const current = task.value
    if (!current) {
        return
    }
    openTaskWindow(current.id, nav.value)
    beforeClose()
    taskStore.viewing = 0
}

onScopeDispose(registerCommand('task.open', id => {
    if (id > 0 && isNewWindowClick()) {
        openTaskWindow(id)
    } else if (id > 0 && !openNativeTask(id)) {
        void openTask(id)
    }
}))
onScopeDispose(registerCommand('task.receive', id => {
    if (openNativeTask(id, true)) {
        return
    }
    markReceive(id)
    void openTask(id)
}))
onScopeDispose(registerCommand('task.save', () => {
    if (!open.value) {
        return false
    }
    detail.value?.checkUpdate(true)
}))

/** 有右侧讨论栏时详情区限高（左侧内容自己滚动），和讨论栏的最小高度配套 */
const detailMaxHeight = computed(() => column.value
    ? `${Math.min(1100, windowState.height) - (windowState.height > 900 ? 200 : 70) - 30}px`
    : undefined)
</script>

<template>
    <DooModal
        ref="modal"
        v-model:open="open"
        :width="90"
        scroll="modal"
        :before-close="beforeClose"
        class="transition-[max-width] duration-200 [&>button]:z-2"
        :style="{maxWidth: column ? '1200px' : '700px'}"
    >
        <div v-if="task" class="-mt-8 mr-[-32px] mb-3 ml-[-15px] pr-[22px] pb-2.5">
            <TaskDetail
                v-if="loaded"
                ref="detail"
                v-model:nav="nav"
                :task
                modal
                :style="{maxHeight: detailMaxHeight}"
                @open-window="openInWindow"
            />
            <TaskSkeleton v-else :task modal />
        </div>
        <div v-else-if="open" class="flex h-40 items-center justify-center">
            <div class="h-3.5 w-1/2 rounded-sm bg-skeleton" />
        </div>
    </DooModal>
</template>
