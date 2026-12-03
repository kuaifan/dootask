<script setup lang="ts">
/**
 * 左上角用户菜单：头像、昵称（有新版本时带红点），点开是个人、系统、管理入口
 * - 按管理员 / 普通用户和系统功能开关显示，按组排列，组间分隔线
 * - 「最近打开的任务」子菜单每次展开都重新拉取，最多 10 条，末项「查看更多...」打开最近打开抽屉
 */
import {computed, ref, watch} from 'vue'
import {useWindowSize} from '@vueuse/core'
import {ChevronDown, ChevronUp} from 'lucide-vue-next'
import {get} from '@/api/client'
import {clearCacheOnNextLaunch} from '@/app/cache'
import {goForward} from '@/app/navigation'
import {signOut} from '@/app/session'
import {$L} from '@/i18n'
import {mcpRunning, setMcpRunning} from '@/ai/mcp-server'
import {isElectron} from '@/platform/env'
import {reloadPage} from '@/platform/page'
import {useOwnerViewStore} from '@/project/owner-view'
import {useFunctionsStore} from '@/system/functions'
import {useVersionStore} from '@/system/version'
import TaskFlowTag from '@/task/TaskFlowTag.vue'
import {dialog} from '@/ui/dialog'
import {joinMenuGroups, type DropdownOption} from '@/ui/dropdown'
import UserAvatar from '@/user/UserAvatar.vue'
import {useUserStore} from '@/user/store'
import {useBadgeStore} from '../badges'
import {runCommand} from '../commands'
import {openDownloadWindow} from '../download-window'
import {showDrawer} from '../drawers'

interface BrowsedTask {
    id: number
    name: string
    flow_item_name?: string
    flow_item_status?: string
    flow_item_color?: string
}

const RECENT_LIMIT = 10

const user = useUserStore()
const functions = useFunctionsStore()
const version = useVersionStore()
const badges = useBadgeStore()
const ownerView = useOwnerViewStore()
const {height} = useWindowSize()

const open = ref(false)
const recentTasks = ref<BrowsedTask[]>([])
let recentLoading = false

const hasNewVersion = computed(() => !!version.clientNewVersion || (user.isAdmin && !!version.systemNewVersion))
const showDownloadClient = computed(() => !!version.clientDownloadUrl)

function taskCommand(id: number): string {
    return `task.${id}`
}

const recentMenu = computed<DropdownOption[]>(() => {
    const tasks = recentTasks.value.slice(0, RECENT_LIMIT)
    if (tasks.length === 0) {
        return [{label: $L('暂无打开记录'), disabled: true}]
    }
    return [
        ...tasks.map(task => ({label: task.name, command: taskCommand(task.id)})),
        {label: $L('查看更多...'), command: 'recentMore'},
    ]
})

const teamMenu = computed<DropdownOption[]>(() => [
    {label: $L('团队管理'), command: 'team'},
    {label: $L('导出任务统计'), command: 'exportTask'},
    {label: $L('导出超期任务'), command: 'exportOverdueTask'},
    ...functions.enabled('checkin') ? [{label: $L('导出签到数据'), command: 'exportCheckin'}] : [],
])

const items = computed(() => {
    const visible = (show: boolean, item: DropdownOption) => show ? [item] : []
    const versionItems = [
        ...visible(showDownloadClient.value, {label: $L('客户端下载'), command: 'downloadClient'}),
        ...visible(!!version.clientNewVersion, {label: $L('更新客户端'), command: 'version'}),
    ]
    const groups: DropdownOption[][] = [[
        ...visible(functions.enabled('recent'), {label: $L('最近打开的任务'), children: recentMenu.value}),
        ...visible(functions.enabled('favorite'), {label: $L('我的收藏'), command: 'favorite'}),
        ...visible(isElectron, {label: $L('下载内容'), command: 'download'}),
        ...visible(isElectron, {label: $L('启用桌面 MCP 服务器'), command: 'mcpServer', checked: mcpRunning.value}),
    ]]
    const ownerViewItems = visible(ownerView.available, {label: $L('负责人视角'), command: 'ownerView'})
    if (user.isAdmin) {
        groups.push(
            [
                {label: $L('个人设置'), command: 'personal'},
                {label: $L('系统设置'), command: 'system'},
                {label: 'License Key', command: 'license'},
            ],
            [
                ...visible(!!version.systemNewVersion, {label: $L('更新系统'), command: 'system-update'}),
                ...versionItems,
            ],
            [
                {label: $L('所有项目'), command: 'allProject'},
                {label: $L('已归档的项目'), command: 'archived'},
            ],
            [{label: $L('团队管理'), children: teamMenu.value}, ...ownerViewItems],
        )
    } else {
        groups.push(
            [{label: $L('个人设置'), command: 'personal'}],
            versionItems,
            [
                ...visible(functions.enabled('report'), {label: $L('工作报告'), command: 'report'}),
                {label: $L('已归档的项目'), command: 'archived'},
            ],
            ownerViewItems,
        )
    }
    groups.push([
        {label: $L('清除缓存'), command: 'clearCache'},
        {label: $L('退出登录'), command: 'logout', danger: true},
    ])
    return joinMenuGroups(groups)
})

/** 菜单项右侧的角标 */
function itemBadge(command: DropdownOption['command']): {text?: string, count?: number} | null {
    switch (command) {
        case 'version':
            return {text: version.clientNewVersion}
        case 'system-update':
            return {text: version.systemNewVersion}
        case 'report':
            return badges.report > 0 ? {count: badges.report} : null
        case 'ownerView':
            return ownerView.enabled ? {count: ownerView.ids.length} : null
        default:
            return null
    }
}

/** 子菜单里的任务项：command → 任务 */
const taskOf = computed(() => new Map<DropdownOption['command'], BrowsedTask>(recentTasks.value.map(task => [taskCommand(task.id), task])))

async function loadRecent() {
    if (recentLoading || !functions.enabled('recent')) {
        return
    }
    recentLoading = true
    try {
        const {data} = await get<BrowsedTask[]>('users/task/browse', {limit: 20})
        recentTasks.value = (Array.isArray(data) ? data : []).filter(task => task.id > 0)
    } catch (error) {
        console.warn('[recent-task]', error)
    } finally {
        recentLoading = false
    }
}

watch(open, value => {
    if (value) {
        void loadRecent()
    }
})

function logout() {
    void dialog.confirm({
        title: $L('退出登录'),
        content: $L('你确定要登出系统吗？'),
        okType: 'danger',
        onOk: () => signOut(false),
    })
}

function onCommand(command: DropdownOption['command']) {
    const task = taskOf.value.get(command)
    if (task) {
        runCommand('task.open', task.id)
        return
    }
    switch (command) {
        case 'recentMore':
        case 'favorite':
        case 'allProject':
        case 'archived':
        case 'team':
            showDrawer(command === 'recentMore' ? 'recent' : command)
            return
        case 'report':
            runCommand('report.open')
            return
        case 'ownerView':
            runCommand('project.ownerView')
            return
        case 'download':
            openDownloadWindow()
            return
        case 'mcpServer':
            runCommand('mcp.helper')
            if (!mcpRunning.value) {
                setMcpRunning(true)
            }
            return
        case 'downloadClient':
            runCommand('client.download')
            return
        case 'version':
            runCommand('client.update')
            return
        case 'exportTask':
            runCommand('export.task')
            return
        case 'exportCheckin':
            runCommand('export.checkin')
            return
        case 'exportOverdueTask':
            runCommand('export.overdue')
            return
        case 'clearCache':
            void clearCacheOnNextLaunch('handle').then(() => reloadPage())
            return
        case 'logout':
            logout()
            return
        case 'personal':
        case 'system':
        case 'license':
        case 'system-update':
            goForward({name: `manage-setting-${command}`})
    }
}
</script>

<template>
    <div class="w-[86%] shrink-0">
        <DooDropdown
            v-model:open="open"
            block
            width="reference"
            size="large"
            :items="items"
            :max-height="height - 120"
            @command="onCommand"
        >
            <div
                class="mt-[27px] flex cursor-pointer items-center rounded-[8px] bg-surface-overlay px-2.5 py-1.5 transition-shadow duration-300"
                :class="open && 'shadow-md'"
            >
                <UserAvatar :userid="user.userId" :size="36" />
                <span class="min-w-0 flex-1 truncate pl-3 text-[16px] font-semibold">{{ user.info.nickname }}</span>
                <DooBadge v-if="hasNewVersion" class="mr-0.5 ml-1.5" dot />
                <div class="flex flex-col items-center justify-center pr-0.5 pl-4 text-[12px]">
                    <DooIcon :icon="ChevronUp" class="-m-px" />
                    <DooIcon :icon="ChevronDown" class="-m-px" />
                </div>
            </div>
            <template #item="{item}">
                <div v-if="taskOf.has(item.command)" class="flex min-w-0 max-w-[600px] flex-1 items-center gap-1.5">
                    <TaskFlowTag
                        v-if="taskOf.get(item.command)?.flow_item_name"
                        :name="taskOf.get(item.command)!.flow_item_name!"
                        :status="taskOf.get(item.command)!.flow_item_status"
                        :color="taskOf.get(item.command)!.flow_item_color"
                    />
                    <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
                </div>
                <template v-else-if="itemBadge(item.command)">
                    <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
                    <DooBadge v-bind="itemBadge(item.command)" />
                </template>
            </template>
        </DooDropdown>
    </div>
</template>
