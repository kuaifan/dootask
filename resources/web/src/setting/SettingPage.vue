<script setup lang="ts">
/**
 * 设置页（/manage/setting）
 * - 横屏：标题 + 左侧菜单 + 右侧子页；直接进 /manage/setting 时换到个人设置
 * - 竖屏：页面栈里每个子页是单独一层，/manage/setting 这一层显示设置首页，子页这一层只显示导航栏和子页
 * - 每次进入刷新服务器版本和登录设备数，以及资料卡上的个性标签（按缓存时效）
 */
import {computed, onActivated, watch} from 'vue'
import {RouterView, useRoute} from 'vue-router'
import {goForward} from '@/app/navigation'
import {usePageTitle} from '@/app/title'
import {windowState} from '@/app/window-state'
import {$L} from '@/i18n'
import NavBar from '@/shell/mobile/NavBar.vue'
import {useUserExtraStore} from '@/user/extra'
import {useUserStore} from '@/user/store'
import {useSettingMenuContext} from './actions'
import {desktopMenu, mobileMenuGroups, settingTitle} from './menu'
import {refreshServerInfo} from './server-info'
import SettingMenuDesktop from './SettingMenuDesktop.vue'
import SettingMenuMobile from './SettingMenuMobile.vue'

defineOptions({name: 'SettingPage'})

const route = useRoute()
const context = useSettingMenuContext()
const menu = computed(() => desktopMenu(context.value))
const groups = computed(() => mobileMenuGroups(context.value))
const isIndex = computed(() => route.name === 'manage-setting')
const title = computed(() => settingTitle(menu.value, route.name))

usePageTitle(title)
const user = useUserStore()
const extras = useUserExtraStore()

onActivated(() => {
    refreshServerInfo()
    extras.load(user.userId).catch(error => console.warn('[setting]', error))
})

watch([isIndex, () => windowState.landscape], ([index, landscape]) => {
    if (index && landscape) {
        goForward({name: 'manage-setting-personal'}, true)
    }
}, {immediate: true})
</script>

<template>
    <SettingMenuMobile v-if="windowState.portrait && isIndex" :groups="groups" />
    <div v-else-if="windowState.portrait" class="flex flex-col overflow-hidden! bg-mobile-page [--mobile-header-bg:var(--color-mobile-page)]">
        <NavBar :title="title" />
        <div class="relative min-h-0 flex-1">
            <RouterView v-slot="{Component}">
                <component :is="Component" class="absolute inset-0 overflow-auto pb-(--safe-bottom)" />
            </RouterView>
        </div>
    </div>
    <div v-else class="flex flex-col overflow-hidden! bg-canvas">
        <div class="mx-8 mt-8 mb-4 shrink-0">
            <h1 class="truncate text-[28px] font-semibold text-text">{{ $L('设置') }}</h1>
        </div>
        <div class="flex min-h-0 flex-1 pb-4">
            <nav class="z-1 w-[200px] shrink-0 overflow-auto border-r border-separator">
                <SettingMenuDesktop :menu="menu" />
            </nav>
            <div class="relative flex min-w-0 flex-1 flex-col overflow-hidden">
                <div class="px-8 py-3 text-[20px] font-medium text-text">{{ title }}</div>
                <div class="relative min-h-0 flex-1">
                    <RouterView v-slot="{Component}">
                        <component :is="Component" class="absolute inset-0 overflow-auto" />
                    </RouterView>
                </div>
            </div>
        </div>
    </div>
</template>
