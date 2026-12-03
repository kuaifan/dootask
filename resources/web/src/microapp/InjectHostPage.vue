<script setup lang="ts">
/**
 * 外部应用（external）的宿主页 /single/apps-inject/:name（contract 第 6.2 节 electron / app 通道），透明地叠在外部页面上，
 * 平时隐藏：有弹窗时铺满，只有轻提示时只占顶部
 * - Electron：主进程把它叠在外部标签上（electron/lib/inject-host.js）；关闭标签（关闭按钮、⌘ / Ctrl+W、应用 close()）前先问应用
 * - App：原生应用页把它叠在外部页面的 WebView 上；胶囊由原生画（应用能改胶囊菜单）；胶囊菜单「关闭应用」经 requestClose 先问应用，
 *   后台超出上限经 evict 问（不弹确认）；返回交给网页时（nativeBack）先关这里的弹层，再发 native_back 给应用；休眠时应用收到不可见
 * - 配置从 cacheMicroApps 按 name 取最近一条；和页面之间的消息由主进程 / 原生转发（只转发 origin 在应用登记范围里的页面）
 * - 打开任务、会话等主程序界面的接口转给主窗口 / 主页面执行（main-command.ts）
 * - 关闭询问按 contract 第 4.5.2 节（close-ask.ts）；询问没结束再关时直接关；应用自己 close() 直接关
 */
import {onMounted, onScopeDispose, ref, watch} from 'vue'
import {useRoute} from 'vue-router'
import {onWindowClose} from '@/app/electron-shell'
import {$L} from '@/i18n'
import {appWindowHibernated, appWindowSend, isAppWindow, onAppWindow} from '@/platform/app-window'
import {electronListen, electronSend} from '@/platform/electron'
import {onSafeAreaChange} from '@/platform/safe-area'
import {runAppCommand} from '@/shell/main-command'
import {idbGet} from '@/storage/idb'
import {themeName} from '@/system/theme'
import {dialog} from '@/ui/dialog'
import {closeTopLayer, hasLayer} from '@/ui/layer/stack'
import {closeAllowed} from './close-ask'
import type {MicroAppConfig} from './config'
import AppImageSelect, {selectImage} from './AppImageSelect.vue'
import AppUserSelect, {selectUsers} from './AppUserSelect.vue'
import {capsuleRect, nativeCapsuleOffset, setCapsulePosition, watchCapsuleRect, type NativeBackSource} from './host'
import {hostMethods, mainHostContext, welcomePayload, type HostWindowControl, type NativeBackOptions} from './host-api'
import {overlayMode, type OverlayMode} from './overlay'
import {createHostSession, type HostSession} from './protocol'

/** 和外部页面、外壳之间的传输 */
interface Transport {
    send: (raw: string) => void
    listen: (receive: (raw: string) => void) => () => void
    overlay: (mode: OverlayMode) => void
    close: () => void
    ready: () => void
}

const appTransport: Transport = {
    send: data => appWindowSend('hostMessage', {data}),
    listen: receive => onAppWindow('appMessage', ({data}) => receive(data)),
    overlay: mode => appWindowSend('overlay', {mode}),
    close: () => appWindowSend('close'),
    ready: () => {},
}

const electronTransport: Transport = {
    send: raw => electronSend('injectHostMessage', raw),
    listen: receive => electronListen<string>('injectAppMessage', receive),
    overlay: mode => electronSend('injectHostOverlay', mode),
    close: () => electronSend('windowDestroy'),
    ready: () => electronSend('injectHostReady'),
}

const transport = isAppWindow ? appTransport : electronTransport

const route = useRoute()

let session: HostSession | null = null
let beforeClose = false
let askingClose = false
/** 应用登记了 onNativeBack 时的选项（null 为没登记） */
const nativeBack = ref<NativeBackOptions | null>(null)
const disposers: (() => void)[] = []

/** 问过应用能否关闭（confirm：拦住时弹确认）；没登记、没握手、询问没结束时直接放行 */
async function askClose(confirm: boolean): Promise<boolean> {
    const current = session
    if (!beforeClose || !current?.ready || askingClose) {
        return true
    }
    askingClose = true
    try {
        return await closeAllowed(() => current.ask('before_close'), confirm)
    } finally {
        askingClose = false
    }
}

async function requestClose() {
    if (await askClose(true)) {
        transport.close()
    }
}

/** App 的原生返回交给这里：先关弹层，再交给应用；都没有了由原生离开 */
function onNativeBack() {
    if (closeTopLayer()) {
        return
    }
    if (nativeBack.value) {
        session?.emit('native_back', {source: 'back'} satisfies {source: NativeBackSource})
    } else {
        appWindowSend('leave')
    }
}

function windowControl(app: MicroAppConfig): HostWindowControl {
    return {
        presentation: () => 'page',
        capsuleRect: () => isAppWindow ? capsuleRect(app) : {top: 0, right: 0, width: 0, height: 0},
        close: () => transport.close(),
        ...isAppWindow && {
            setCapsuleMenus: menus => appWindowSend('menus', {menus: JSON.parse(JSON.stringify(menus))}),
            setCapsulePosition: position => setCapsulePosition(app, position),
        },
        setBeforeClose: enabled => {
            beforeClose = enabled
        },
        setNativeBack: options => {
            nativeBack.value = options
        },
        // 应用里没处理的 Esc：先关这里的弹层；外部应用整页显示，应用登记了 onNativeBack 才交给应用，没登记不做任何事
        escape: () => {
            if (!closeTopLayer() && nativeBack.value) {
                session?.emit('native_back', {source: 'escape'} satisfies {source: NativeBackSource})
            }
        },
        openApp: (id, key, query) => {
            runAppCommand('microapp.open', {id, key, query})
            return Promise.resolve()
        },
    }
}

/** 外壳的关闭请求：Electron 关标签（关闭按钮、⌘ / Ctrl+W，返回 true 表示这里接手）；App 胶囊菜单「关闭应用」、后台超出上限挤掉 */
function listenClose(): (() => void)[] {
    if (!isAppWindow) {
        return [onWindowClose(() => {
            if (!beforeClose || askingClose) {
                return false
            }
            void requestClose()
            return true
        })]
    }
    return [
        onAppWindow('requestClose', () => {
            void requestClose()
        }),
        onAppWindow('evict', async () => {
            if (await askClose(false)) {
                appWindowSend('close')
            } else {
                appWindowSend('evictBlocked')
            }
        }),
        onAppWindow('nativeBack', onNativeBack),
        // 这里的弹层开着时画返回指示器，否则按应用登记时的
        watch(() => ({
            enabled: !!nativeBack.value || hasLayer(),
            indicator: hasLayer() || nativeBack.value?.indicator !== false,
        }), state => appWindowSend('nativeBack', state), {immediate: true}),
        watch(appWindowHibernated, hibernated => session?.emit('visibility', {visible: !hibernated})),
    ]
}

function start(app: MicroAppConfig) {
    const ctx = mainHostContext(app.id, windowControl(app), selectUsers, selectImage)
    const methods = hostMethods(ctx)
    const current = createHostSession({
        send: message => transport.send(JSON.stringify(message)),
        welcome: () => welcomePayload(ctx, app.key, methods, isAppWindow ? 'app' : 'electron'),
        methods,
    })
    session = current
    disposers.push(
        transport.listen(raw => {
            try {
                current.receive(JSON.parse(raw))
            } catch {
                // 不是 JSON 的忽略
            }
        }),
        ...listenClose(),
        onAppWindow('menu', ({value}) => current.emit('capsule.menu', {value})),
        watch(themeName, theme => current.emit('theme', theme)),
        onSafeAreaChange(area => current.emit('safe_area', area)),
        ...isAppWindow
            ? [
                    watchCapsuleRect(() => app, rect => current.emit('capsule', rect)),
                    watch(() => nativeCapsuleOffset(app), offset => offset && appWindowSend('capsule', offset), {deep: true, immediate: true}),
                ]
            : [],
        () => current.dispose(),
    )
    if (isAppWindow) {
        appWindowSend('menus', {menus: JSON.parse(JSON.stringify(app.capsuleMenus))})
    }
    transport.ready()
}

watch(overlayMode, mode => transport.overlay(mode))

onMounted(async () => {
    for (const el of [document.documentElement, document.body]) {
        el.style.setProperty('background', 'transparent', 'important')
    }
    const name = typeof route.params.name === 'string' ? route.params.name : ''
    const app = (await idbGet('cacheMicroApps') ?? []).findLast(item => item.name === name)
    if (!app) {
        void dialog.error($L('应用不存在'))
        return
    }
    start(app)
})

onScopeDispose(() => disposers.forEach(dispose => dispose()))
</script>

<template>
    <AppUserSelect />
    <AppImageSelect />
</template>
