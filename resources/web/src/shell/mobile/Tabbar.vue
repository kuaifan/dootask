<script setup lang="ts">
/**
 * 移动端底栏：仪表盘、项目、消息、通讯录、应用，带角标
 * - Tab 之间切换用 replace（不进历史，返回键不会在 Tab 间来回跳）
 * - 点当前所在的 Tab 交给页面处理（如消息页滚到下一条未读）
 * - 上方浮着网络异常提示条
 */
import {computed, type Component} from 'vue'
import type {RouteLocationNormalizedLoaded} from 'vue-router'
import {ContactRound, Gauge, Layers, LayoutGrid, MessagesSquare} from 'lucide-vue-next'
import {goForward} from '@/app/navigation'
import NetworkAlert from '@/app/NetworkAlert.vue'
import {$L} from '@/i18n'
import {useBadgeStore} from '../badges'
import {runCommand} from '../commands'
import {activeTab, tabLocation, type TabName} from '../tabs'

interface TabItem {
    name: TabName
    label: string
    icon: Component
}

/** 所在那一层页面的路由（底栏随页面层推入滑出，不能用全局当前路由） */
const {route} = defineProps<{route: RouteLocationNormalizedLoaded}>()

const badges = useBadgeStore()

const items = computed<TabItem[]>(() => [
    {name: 'dashboard', label: $L('仪表盘'), icon: Gauge},
    {name: 'project', label: $L('项目'), icon: Layers},
    {name: 'dialog', label: $L('消息'), icon: MessagesSquare},
    {name: 'contacts', label: $L('通讯录'), icon: ContactRound},
    {name: 'application', label: $L('应用'), icon: LayoutGrid},
])

const active = computed(() => activeTab(route))

function open(name: TabName) {
    if (active.value === name) {
        runCommand('tab.reselect', name)
        return
    }
    goForward(tabLocation(name), true)
}

const BADGE = 'absolute top-0 left-1/2'
</script>

<template>
    <nav class="relative z-99 shrink-0 bg-mobile-bar pb-(--safe-bottom) [@media(height<=400px)]:hidden">
        <NetworkAlert />
        <ul class="relative flex h-[60px] items-center justify-center before:absolute before:inset-x-0 before:top-0 before:h-px before:origin-top before:scale-y-50 before:bg-separator">
            <li
                v-for="item in items"
                :key="item.name"
                class="relative flex h-full w-0 flex-1 cursor-pointer list-none flex-col items-center justify-center"
                :class="active === item.name ? 'text-primary' : 'text-text-2'"
                @click="open(item.name)"
            >
                <DooIcon :icon="item.icon" :stroke-width="1.5" class="my-[5px] text-[24px]" />
                <div class="max-w-[92%] truncate text-[12px] leading-[18px]">{{ item.label }}</div>
                <template v-if="item.name === 'dashboard'">
                    <DooBadge v-if="badges.dashboardBadge" :class="BADGE" size="small" :type="badges.dashboardBadge.type" :count="badges.dashboardBadge.count" />
                </template>
                <DooBadge v-else-if="item.name === 'dialog'" :class="BADGE" size="small" :text="badges.messageText" />
                <template v-else-if="item.name === 'application'">
                    <DooBadge v-if="badges.application.count > 0" :class="BADGE" size="small" :count="badges.application.count" />
                    <DooBadge v-else-if="badges.application.dot" class="absolute top-1.5 left-1/2 ml-3" size="small" dot />
                </template>
            </li>
        </ul>
    </nav>
</template>
