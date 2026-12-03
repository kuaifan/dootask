<script setup lang="ts">
/**
 * 侧栏导航：仪表盘、日历（系统关闭日历时隐藏）、消息、文件（回到上次打开的文件夹）、应用，以及放在主导航的微应用菜单，带角标
 * 下面是已打开的应用（不加标题，同项目列表）：整页打开的（内容保留）和窗口打开的应用，点击切回 / 提到最前，悬停出现关闭按钮（问过应用再关），
 *   右键（触屏长按）弹出和胶囊同样的操作：打开方式、新窗口、重新加载、关闭应用
 * sticky 时吸顶（侧栏按留给项目列表的高度决定），项目列表从下面滚过；默认插槽放在导航下面一起吸顶（项目的「我的 / 负责人视角」切换）
 */
import {computed, ref, useTemplateRef, type Component} from 'vue'
import {useRoute} from 'vue-router'
import {CalendarDays, File, Gauge, LayoutGrid, MessagesSquare, X} from 'lucide-vue-next'
import {goForward} from '@/app/navigation'
import {fileHomeLocation} from '@/file/last-folder'
import {$L} from '@/i18n'
import {useAppBadgeStore} from '@/microapp/badges'
import {appMenuGroups, runAppMenu} from '@/microapp/app-menu'
import {findApp, openedApps, placementOf, requestClose, showOpenedApp} from '@/microapp/host'
import {useMicroAppStore} from '@/microapp/store'
import {runCommand} from '@/shell/commands'
import {useFunctionsStore} from '@/system/functions'
import type DooDropdown from '@/ui/DooDropdown.vue'
import {joinMenuGroups, type DropdownOption} from '@/ui/dropdown'
import {useBadgeStore} from '../badges'

type NavName = 'dashboard' | 'calendar' | 'messenger' | 'file' | 'application'

interface NavItem {
    name: NavName
    label: string
    icon: Component
}

const {sticky = true} = defineProps<{
    sticky?: boolean
}>()

defineSlots<{
    default?(): unknown
}>()

const route = useRoute()
const functions = useFunctionsStore()
const badges = useBadgeStore()
const microApps = useMicroAppStore()
const appBadges = useAppBadgeStore()

const ITEM = 'relative mx-auto my-[5px] flex h-9 w-full shrink-0 cursor-pointer items-center rounded-[4px] px-[4%] text-text-2 first:mt-3'

const items = computed<NavItem[]>(() => [
    {name: 'dashboard', label: $L('仪表盘'), icon: Gauge},
    ...functions.enabled('calendar') ? [{name: 'calendar' as const, label: $L('日历'), icon: CalendarDays}] : [],
    {name: 'messenger', label: $L('消息'), icon: MessagesSquare},
    {name: 'file', label: $L('文件'), icon: File},
    {name: 'application', label: $L('应用'), icon: LayoutGrid},
])

const pages = computed(() => openedApps().map(app => ({
    name: app.name,
    title: app.title,
    active: app.isOpen && placementOf(app) === 'page',
    icon: microApps.menus.find(menu => menu.name === app.name)?.icon ?? '',
})))

const appMenu = useTemplateRef<InstanceType<typeof DooDropdown>>('appMenu')
const operateName = ref('')
const operateOpen = ref(false)
const operateMenu = computed<DropdownOption[]>(() => {
    const app = findApp(operateName.value)
    return app ? joinMenuGroups(appMenuGroups(app)) : []
})

/** 菜单从应用条下方弹出（右键位置的横坐标），同项目列表 */
function onContextMenu(name: string, event: MouseEvent) {
    event.preventDefault()
    operateName.value = name
    const {top, height} = (event.currentTarget as Element).getBoundingClientRect()
    appMenu.value?.openAt({x: event.clientX, y: top, height})
}

function onOperate(_command: DropdownOption['command'], item: DropdownOption) {
    const app = findApp(operateName.value)
    if (app) {
        runAppMenu(app, item)
    }
}

async function open(name: NavName) {
    goForward(name === 'file' ? await fileHomeLocation() : {name: `manage-${name}`})
}
</script>

<template>
    <div class="top-0 z-2 mx-auto w-[80%] bg-sidebar-bg" :class="sticky ? 'sticky' : 'relative'">
        <ul class="flex w-full flex-col">
            <li
                v-for="item in items"
                :key="item.name"
                :class="[ITEM, route.name === `manage-${item.name}` && 'bg-surface']"
                @click="open(item.name)"
            >
                <DooIcon :icon="item.icon" class="mr-2.5 text-[20px] opacity-30" />
                <div class="min-w-0 flex-1 truncate">{{ item.label }}</div>
                <template v-if="item.name === 'dashboard'">
                    <DooBadge v-if="badges.dashboardBadge" class="ml-3" :type="badges.dashboardBadge.type" :count="badges.dashboardBadge.count" />
                </template>
                <DooBadge v-else-if="item.name === 'messenger'" class="ml-3" :text="badges.messageText" />
                <template v-else-if="item.name === 'application'">
                    <DooBadge v-if="badges.application.count > 0" class="ml-3" :count="badges.application.count" />
                    <DooBadge v-else-if="badges.application.dot" class="ml-3" dot />
                </template>
            </li>
            <li v-for="menu in microApps.mainMenus" :key="menu.name" :class="ITEM" @click="runCommand('microapp.open', {id: menu.id, key: menu.key, newWindow: $event.metaKey || $event.ctrlKey})">
                <div class="mr-2.5 size-5 shrink-0 bg-contain bg-center bg-no-repeat" :style="{backgroundImage: `url(${menu.icon})`}" />
                <div class="min-w-0 flex-1 truncate">{{ menu.label }}</div>
                <DooBadge v-if="appBadges.badge(menu.id, menu.key).count > 0" class="ml-3" :count="appBadges.badge(menu.id, menu.key).count" />
                <DooBadge v-else-if="appBadges.badge(menu.id, menu.key).dot" class="ml-3" dot />
            </li>
        </ul>
        <template v-if="pages.length > 0">
            <ul class="flex w-full flex-col">
                <li
                    v-for="page in pages"
                    :key="page.name"
                    :class="[ITEM, 'group/page', operateOpen && operateName === page.name ? 'bg-fill-pressed' : page.active && 'bg-surface']"
                    @click="showOpenedApp(page.name)"
                    @contextmenu="onContextMenu(page.name, $event)"
                >
                    <div class="mr-2.5 size-5 shrink-0 bg-contain bg-center bg-no-repeat" :style="page.icon ? {backgroundImage: `url(${page.icon})`} : undefined" />
                    <div class="min-w-0 flex-1 truncate">{{ page.title }}</div>
                    <button
                        type="button"
                        class="ml-2 flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-[4px] text-text-3 opacity-0 group-hover/page:opacity-100 hover:bg-fill-button-hover hover:text-text"
                        :aria-label="$L('关闭')"
                        @click.stop="requestClose(page.name)"
                    >
                        <DooIcon :icon="X" class="text-[14px]" />
                    </button>
                </li>
            </ul>
        </template>
        <slot />
        <DooDropdown
            ref="appMenu"
            v-model:open="operateOpen"
            trigger="manual"
            placement="bottom"
            :items="operateMenu"
            @command="onOperate"
        />
    </div>
</template>
