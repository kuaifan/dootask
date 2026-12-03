<script setup lang="ts">
/**
 * 会话、任务独立页（/single/dialog、/single/task）的外壳：登记这两页里要用的命令，挂对应的弹窗
 * - 打开会话：另开会话独立窗口（打开的就是本页会话时原地定位，见 dialog/open.ts）
 * - 打开任务（子任务打开所在主任务）：已是本页任务时不动；否则先保存本页没保存的修改，再把本窗口换成该任务
 *   （Electron 子窗口连窗口名一起换，同一任务的窗口只开一个；浏览器新标签里是页面跳转）
 *   ⌘ / Ctrl + 点击时另开任务独立窗口
 * - 查看用户、创建群组、接龙、投票、新建任务、任务操作菜单在本窗口弹出
 */
import {onScopeDispose} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import {isNewWindowClick} from '@/app/new-window-click'
import {routeId} from '@/app/single'
import {userUrl} from '@/app/user-url'
import VoteModal from '@/dialog/compose/VoteModal.vue'
import WordChainModal from '@/dialog/compose/WordChainModal.vue'
import CreateGroupModal from '@/dialog/manage/CreateGroupModal.vue'
import {registerDialogCommands} from '@/dialog/open'
import {electronSend} from '@/platform/electron'
import {env} from '@/platform/env'
import {apiUrl} from '@/platform/url'
import {useTaskStore} from '@/task/store'
import TaskAdd from '@/task/TaskAdd.vue'
import TaskOperation from '@/task/TaskOperation.vue'
import {openTaskWindow} from '@/task/view'
import UserDetailModal from '@/user/detail/UserDetailModal.vue'
import {registerCommand, runCommand} from './commands'

const route = useRoute()
const router = useRouter()
const taskStore = useTaskStore()

function openTask(id: number) {
    const target = taskStore.find(id)?.parent_id || id
    if (target <= 0 || (route.name === 'single-task' && routeId(route.params['taskId']) === target)) {
        return
    }
    if (isNewWindowClick()) {
        openTaskWindow(target)
        return
    }
    runCommand('task.save')
    if (env.isSubWindow) {
        electronSend('updateWindow', {name: `task-${target}`, path: userUrl(apiUrl(`../single/task/${target}`))})
    } else {
        void router.push({name: 'single-task', params: {taskId: target}})
    }
}

onScopeDispose(registerDialogCommands())
onScopeDispose(registerCommand('task.open', openTask))
onScopeDispose(registerCommand('task.receive', openTask))
</script>

<template>
    <RouterView />
    <UserDetailModal />
    <CreateGroupModal />
    <WordChainModal />
    <VoteModal />
    <TaskAdd />
    <TaskOperation />
</template>
