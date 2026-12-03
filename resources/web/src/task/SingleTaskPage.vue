<script setup lang="ts">
/**
 * 任务独立页 /single/task/:taskId（Electron 子窗口、浏览器新标签），query navActive 指定右侧默认栏（讨论 / 动态 / 流转）
 * - 拉任务（含归档），子任务换成所在主任务；再拉描述、附件、子任务，记浏览历史；拉不到报错后关闭窗口
 * - 标题为任务名；任务被删除后关闭窗口
 * - Ctrl / ⌘ + S、task.save 命令保存；Electron 关窗口前有没保存的修改时确认放弃（确认框开着时暂停失焦保存）
 * - 横屏：详情和右侧讨论栏左右各自滚动，都贴到窗口底部（详情底部留白、讨论输入框离底边和会话窗口一样）
 * - 隐藏系统标题栏：顶栏（含右栏切换栏）让出系统按钮，空白处拖动窗口
 * - 竖屏（拉窄）：和窄屏任务页一样「讨论」页签是最新消息预览、讨论栏贴在底部（点按进会话页）；没有页面标题栏，更多菜单留在顶栏，顶栏滚动时吸顶
 */
import {computed, onScopeDispose, ref, useTemplateRef, watch} from 'vue'
import {useEventListener} from '@vueuse/core'
import {useRoute} from 'vue-router'
import {onWindowClose} from '@/app/electron-shell'
import {routeId, useSingleLoad} from '@/app/single'
import {usePageTitle} from '@/app/title'
import {useWindowTitleBar} from '@/app/title-bar'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import {electronSend} from '@/platform/electron'
import {registerCommand, runCommand} from '@/shell/commands'
import {dialog} from '@/ui/dialog'
import {loadTaskDetail} from './actions'
import {hasDiscussionEntry} from './detail/discussion'
import TaskDetail from './detail/TaskDetail.vue'
import TaskDiscussBar from './detail/TaskDiscussBar.vue'
import type {TaskNav} from './detail/TaskDialogColumn.vue'
import {useTaskStore} from './store'

const NAVS: TaskNav[] = ['dialog', 'log', 'handoff']

const route = useRoute()
const taskStore = useTaskStore()
const detail = useTemplateRef<InstanceType<typeof TaskDetail>>('detail')

const taskId = computed(() => routeId(route.params['taskId']))
const task = computed(() => taskStore.find(taskId.value))
const nav = ref<TaskNav>(NAVS.includes(route.query['navActive'] as TaskNav) ? route.query['navActive'] as TaskNav : 'dialog')
/** 横屏：详情和讨论栏左右各自滚动 */
const embedded = computed(() => windowState.landscape)

const {data: loaded, spinning} = useSingleLoad(taskId, async () => {
    if (!taskId.value) {
        return null
    }
    const data = await taskStore.loadOne(taskId.value, {archived: 'all'})
    if (data.parent_id > 0) {
        runCommand('task.open', data.parent_id)
        return null
    }
    loadTaskDetail(data.id)
    return data
}, {closeOnError: true})

const showBar = computed(() => !embedded.value && !!loaded.value && !!task.value && nav.value === 'dialog' && hasDiscussionEntry(task.value))

watch(() => !!loaded.value && !task.value, gone => {
    if (gone) {
        window.close()
    }
})

usePageTitle(() => task.value?.name ?? '')
// 顶栏内容中线：横屏上边距 10（隐藏了标题栏时加高，红绿灯离顶部宽松些）+（高 42 - 下边距 10 - 边框 1）/ 2；
// 竖屏顶栏吸顶，上下边距都在顶栏里：10 +（高 58 - 上下边距 20 - 边框 1）/ 2
useWindowTitleBar(() => embedded.value ? 25.5 : 28.5)

function save(): boolean {
    if (!detail.value) {
        return false
    }
    detail.value.checkUpdate(true)
    return true
}

onScopeDispose(registerCommand('task.save', save))

useEventListener(document, 'keydown', event => {
    if ((event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.code === 'KeyS' && save()) {
        event.preventDefault()
    }
})

onScopeDispose(onWindowClose(() => {
    const current = detail.value
    if (!current) {
        return false
    }
    current.pauseBlurSave(true)
    if (!current.checkUpdate(false)) {
        current.pauseBlurSave(false)
        return false
    }
    void dialog.confirm({content: $L('修改的内容尚未保存，确定要放弃修改吗？'), okText: $L('放弃'), okType: 'danger'}).then(ok => {
        if (ok) {
            electronSend('windowDestroy')
        } else {
            current.pauseBlurSave(false)
        }
    })
    return true
}))
</script>

<template>
    <main class="relative flex h-dvh flex-col bg-surface">
        <div class="min-h-0 flex-1" :class="embedded ? 'overflow-hidden' : 'overflow-y-auto overscroll-contain'">
            <TaskDetail
                v-if="loaded && task"
                ref="detail"
                v-model:nav="nav"
                :task
                :sticky-head="!embedded"
                class="pr-5 pl-[15px]"
                :class="embedded ? 'h-full pt-1 in-data-titlebar:pt-2.5' : 'pb-3'"
            />
        </div>
        <TaskDiscussBar v-if="showBar && task" :task />
        <div v-if="spinning" class="absolute inset-0 flex items-center justify-center"><DooSpin /></div>
    </main>
</template>
