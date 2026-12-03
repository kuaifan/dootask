<script setup lang="ts">
/**
 * /manage 下所有页面的外壳：横屏用桌面框架（侧栏 + 页面区），竖屏用移动端框架（页面栈 + 底栏）
 * - 主框架的抽屉、全局搜索、会话弹窗、工作报告、创建群组 / 接龙 / 投票 / 新建项目 / 负责人视角 / 加入项目 / 导出签到数据弹窗、桌面 MCP 服务器、全局效果、快捷键、新消息通知、打开会话的命令在这里挂一次
 * - 未登录时什么都不显示（旧版同样隐藏侧栏和页面区）
 */
import {computed, ref, watch} from 'vue'
import {useMcpServer} from '@/ai/mcp-server'
import McpHelperModal from '@/ai/McpHelperModal.vue'
import {windowState} from '@/app/window-state'
import '@/application/drawers'
import '@/checkin/drawers'
import CheckinExport from '@/checkin/CheckinExport.vue'
import '@/complaint/drawers'
import VoteModal from '@/dialog/compose/VoteModal.vue'
import WordChainModal from '@/dialog/compose/WordChainModal.vue'
import DialogModal from '@/dialog/DialogModal.vue'
import CreateGroupModal from '@/dialog/manage/CreateGroupModal.vue'
import MicroAppHost from '@/microapp/MicroAppHost.vue'
import {useMessageNotify} from '@/dialog/notify'
import {useDialogShell} from '@/dialog/open'
import AddProjectModal from '@/project/AddProjectModal.vue'
import '@/project/drawers'
import ProjectInviteModal from '@/project/invite/ProjectInviteModal.vue'
import OwnerViewModal from '@/project/OwnerViewModal.vue'
import {useReportShell} from '@/report/shell'
import SearchModal from '@/search/SearchModal.vue'
import TaskAdd from '@/task/TaskAdd.vue'
import TaskModal from '@/task/TaskModal.vue'
import TaskExport from '@/task/TaskExport.vue'
import TaskOperation from '@/task/TaskOperation.vue'
import '@/team/drawers'
import UserDetailModal from '@/user/detail/UserDetailModal.vue'
import '@/user/drawers'
import {useUserStore} from '@/user/store'
import DesktopShell from './desktop/DesktopShell.vue'
import {closeDrawer, DRAWER_SIZES, drawerContent, drawerParams, openDrawer, type DrawerName} from './drawers'
import {useShellEffects} from './effects'
import MobileShell from './mobile/MobileShell.vue'
import {useShortcuts} from './shortcuts'

const user = useUserStore()

/** 抽屉关闭动画期间仍按刚才那个抽屉的尺寸、内容渲染 */
const drawerName = ref<DrawerName | null>(null)
const drawerComponent = computed(() => drawerName.value ? drawerContent(drawerName.value) : undefined)

watch(openDrawer, name => {
    if (name) {
        drawerName.value = name
    }
})

function onDrawerOpen(value: boolean) {
    if (!value) {
        closeDrawer()
    }
}

useShellEffects()
useMcpServer()
useShortcuts()
useMessageNotify()
useDialogShell()
useReportShell()
</script>

<template>
    <template v-if="user.userId > 0">
        <MobileShell v-if="windowState.portrait" />
        <DesktopShell v-else />
        <DialogModal v-if="!windowState.portrait" />
        <DooDrawer
            :open="!!openDrawer && !!drawerComponent"
            :size="drawerName ? DRAWER_SIZES[drawerName] : undefined"
            @update:open="onDrawerOpen"
        >
            <component :is="drawerComponent" v-bind="drawerParams" />
        </DooDrawer>
        <SearchModal />
        <CreateGroupModal />
        <WordChainModal />
        <VoteModal />
        <AddProjectModal />
        <OwnerViewModal />
        <ProjectInviteModal />
        <TaskAdd />
        <TaskModal />
        <MicroAppHost />
        <TaskExport />
        <CheckinExport />
        <TaskOperation />
        <McpHelperModal />
        <UserDetailModal />
    </template>
</template>
