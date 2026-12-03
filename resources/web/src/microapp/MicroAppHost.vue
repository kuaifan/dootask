<script setup lang="ts">
/**
 * 应用窗口容器：主框架（embed）和 /single/apps/:name（popout）各挂一个
 * - 渲染铺满的窗口（独立窗口、App 应用窗口，MicroAppFull）、桌面端的浮动窗口（MicroAppWindow），
 *   以及应用 selectUsers 的选人弹窗、selectImage 的选图窗口；网页端的路由页由主框架渲染（MicroAppPages），移动网页的路由页在页面栈里（MicroAppRoute）
 * - 主框架里把路由变化交给 host.syncRoute（地址决定显示哪个路由页）；移动网页登记离开应用时的返回拦截（host.guardMobileBack）
 * - Electron 子窗口关闭前问应用（host.guardWindowClose）
 * - 桌面 Esc 在主程序没开弹层时交给整页、铺满的应用（host.listenPageEscape；浮动窗口的 Esc 由窗口自己处理）
 * - 登记 microapp.open、okr.open 命令（入口不直接依赖容器）；App 应用窗口里不登记，交给主页面打开（main-command.ts）
 * - 退出登录时销毁全部窗口；主题变化由各窗口推送 theme 事件，不重新加载
 * - 所有应用都关掉后：Electron 子窗口销毁窗口，App 应用窗口关闭应用页，浏览器独立窗口（popout）关闭窗口
 * - App 应用窗口里接上原生的胶囊、关闭（host.connectAppWindow）
 * - 独立窗口回到主程序：独立窗口这边交出（listenDockBack、胶囊菜单），主程序这边接收（acceptDockBack）
 */
import {computed, onScopeDispose, watch} from 'vue'
import {useRoute} from 'vue-router'
import {appWindowName, appWindowSend, isAppWindow} from '@/platform/app-window'
import {electronSend} from '@/platform/electron'
import {env, isApp, isElectron} from '@/platform/env'
import {registerCommand} from '@/shell/commands'
import {useUserStore} from '@/user/store'
import {okrDetailsApp, type MicroAppWindowType} from './config'
import {
    acceptDockBack,
    connectAppWindow,
    destroyAllMicroApps,
    guardMobileBack,
    guardWindowClose,
    listenDockBack,
    listenPageEscape,
    microAppState,
    openMicroApp,
    openWindows,
    placementOf,
    setWindowType,
    syncRoute,
} from './host'
import AppImageSelect from './AppImageSelect.vue'
import AppUserSelect from './AppUserSelect.vue'
import MicroAppFull from './MicroAppFull.vue'
import MicroAppWindow from './MicroAppWindow.vue'

const {windowType = 'embed'} = defineProps<{
    windowType?: MicroAppWindowType
}>()

setWindowType(windowType)

const user = useUserStore()
const route = useRoute()

const fullApps = computed(() => microAppState.apps.filter(app => placementOf(app) === 'full'))
const windows = computed(() => openWindows())

watch(() => user.token, token => {
    if (!token) {
        destroyAllMicroApps()
    }
})

if (windowType === 'embed') {
    watch(() => route.fullPath, () => syncRoute(route), {immediate: true})
}

const anyOpen = computed(() => microAppState.apps.some(app => app.isOpen))
watch(anyOpen, open => {
    if (open) {
        return
    }
    if (env.isSubWindow) {
        electronSend('windowDestroy')
    } else if (isAppWindow) {
        appWindowSend('close')
    } else if (windowType === 'popout') {
        window.close()
    }
})

function dockDisposer(): () => void {
    if (windowType === 'popout') {
        return isElectron ? listenDockBack() : () => {}
    }
    return !isElectron || env.isMainWindow ? acceptDockBack() : () => {}
}

function setup(): (() => void)[] {
    if (isAppWindow) {
        return [connectAppWindow(appWindowName)]
    }
    const guards = windowType === 'embed' && !isApp ? [guardMobileBack()] : []
    if (env.isSubWindow) {
        guards.push(guardWindowClose())
    }
    return [
        ...guards,
        registerCommand('microapp.open', request => {
            void openMicroApp(request)
        }),
        registerCommand('okr.open', id => {
            void openMicroApp(okrDetailsApp(id))
        }),
        dockDisposer(),
        listenPageEscape(),
    ]
}

const disposers = setup()
onScopeDispose(() => disposers.forEach(dispose => dispose()))
</script>

<template>
    <MicroAppFull v-for="app in fullApps" :key="app.name" :app="app" />
    <MicroAppWindow v-for="app in windows" :key="app.name" :app="app" />
    <AppUserSelect />
    <AppImageSelect />
</template>
