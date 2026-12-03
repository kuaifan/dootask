<script setup lang="ts">
/**
 * 应用窗口的 frame 通道（协议第 2 版，docs/microapp-window/contract.md 第 6 节）
 * - 只认自己这个 iframe 的 source，并且 origin 等于入口地址的 origin；发消息也只发给这个 origin
 * - 应用发 hello 后回 welcome，之后按方法名调用宿主方法；页面刷新、跳转后重新握手
 * - SDK 应用 10 秒没发 hello 判定为加载失败（管理员自定义菜单不接 SDK，load 即完成）
 * - 浏览器把 5xx 错误页当作加载成功，load 后读同源的导航状态码（只认 5xx）；原生加载错误记 0
 * - 推送：主题变化（theme）、窗口显示 / 隐藏（visibility，App 应用窗口休眠时也算隐藏）、打开方式（presentation）、胶囊位置（capsule）
 * - 加载中、加载失败时 iframe 不绘制：页面还没底色时 iframe 是白底，深色主题下会从窗口圆角漏出白边
 */
import {computed, onBeforeUnmount, onScopeDispose, useTemplateRef, watch} from 'vue'
import {useEventListener} from '@vueuse/core'
import {appWindowHibernated} from '@/platform/app-window'
import {themeName} from '@/system/theme'
import {selectImage} from './AppImageSelect.vue'
import {selectUsers} from './AppUserSelect.vue'
import {finishLoading, microAppState, placementOf, setFrameHandle, setFrameWindow, setLoadError, takeFrameUrl, watchCapsuleRect, windowControl, type MicroAppInstance} from './host'
import {hostMethods, mainHostContext, welcomePayload} from './host-api'
import {createHostSession} from './protocol'

const {app} = defineProps<{
    app: MicroAppInstance
}>()

/** 等 hello 的时间 */
const HELLO_TIMEOUT = 10000

const iframe = useTemplateRef<HTMLIFrameElement>('iframe')
const {name, origin, id, key, sdk} = app
const src = takeFrameUrl(app)
const pending = computed(() => microAppState.loadings.includes(name) || microAppState.loadErrors[name] !== undefined)

let helloTimer: ReturnType<typeof setTimeout> | undefined

const ctx = mainHostContext(id, windowControl(name), selectUsers, selectImage)
const methods = hostMethods(ctx)
const session = createHostSession({
    send: message => iframe.value?.contentWindow?.postMessage(message, origin),
    welcome: () => welcomePayload(ctx, key, methods, 'frame'),
    methods,
    onReady: () => {
        clearTimeout(helloTimer)
        finishLoading(name)
        setFrameHandle(name, {emit: session.emit, ask: session.ask})
    },
    onError: () => setLoadError(name, 0),
})

if (sdk) {
    helloTimer = setTimeout(() => {
        if (!session.ready) {
            setLoadError(name, 0)
        }
    }, HELLO_TIMEOUT)
}

function detectHttpError(): boolean {
    let status = 0
    try {
        const entry = iframe.value?.contentWindow?.performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
        status = entry?.responseStatus ?? 0
    } catch {
        return false
    }
    if (status >= 500) {
        clearTimeout(helloTimer)
        setLoadError(name, status)
        return true
    }
    return false
}

function onLoad() {
    if (!detectHttpError() && !sdk) {
        finishLoading(name)
    }
}

function onError() {
    clearTimeout(helloTimer)
    setLoadError(name, 0)
}

useEventListener(window, 'message', (event: MessageEvent) => {
    if (iframe.value && event.source === iframe.value.contentWindow && event.origin === origin) {
        session.receive(event.data)
    }
})

watch(themeName, theme => session.emit('theme', theme))
watch(() => app.isOpen && !appWindowHibernated.value, visible => session.emit('visibility', {visible}))
watch(() => placementOf(app) === 'window' ? 'window' : 'page', presentation => session.emit('presentation', presentation))
onScopeDispose(watchCapsuleRect(() => app, rect => session.emit('capsule', rect)))

setFrameWindow(name, () => iframe.value?.contentWindow)

onBeforeUnmount(() => {
    clearTimeout(helloTimer)
    setFrameHandle(name, null)
    setFrameWindow(name, null)
    session.dispose()
})
</script>

<template>
    <div class="relative isolate size-full before:absolute before:inset-0 before:-z-1 before:bg-(--micro-body-background-color,transparent)">
        <iframe
            ref="iframe"
            class="block size-full border-0"
            :class="pending && 'invisible'"
            :data-micro-app="name"
            :src="src"
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-modals allow-pointer-lock allow-storage-access-by-user-activation allow-downloads"
            allow="microphone; camera; speaker-selection; geolocation; accelerometer; gyroscope; magnetometer; fullscreen; picture-in-picture; clipboard-read; clipboard-write; display-capture"
            @load="onLoad"
            @error="onError"
        />
    </div>
</template>
