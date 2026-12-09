// 必须第一个导入：地址栏带来的语言要在 i18n 加载前写进本地设置
import {takeLaunchParams} from './app/launch'
import {createApp} from 'vue'
import {createPinia} from 'pinia'
import App from './app/App.vue'
import {setupApi} from './app/api-setup'
import {setupAppShell} from './app/app-shell'
import {setupElectronShell} from './app/electron-shell'
import {setupLifecycle} from './app/lifecycle'
import {setupLinks} from './app/links'
import {setupClickOrigin} from './app/click-origin'
import {setupNewWindowClick} from './app/new-window-click'
import {startRealtime} from './app/realtime'
import {type CacheScope} from './app/cache'
import {isHashRouter, router} from './app/router'
import {initSession} from './app/session'
import {initWindowTitleBar} from './app/title-bar'
import {restoreSettingStack} from './setting/reload'
import './app/window-state'
import './ai/operation'
import './dialog/realtime'
import './dialog/stream'
import {$L, loadLanguage} from './i18n'
import {waitAppBridge} from './platform/app'
import {setupKeyboard} from './platform/keyboard'
import {setupSharedWebView} from './shared-webview/setup'
import {setupSafeArea} from './platform/safe-area'
import {setupBack} from './shell/back'
import {setupWindowActive} from './platform/window-active'
import {apiUrl, hasServer} from './platform/url'
import {setupVConsole} from './platform/vconsole'
import {idbGet, idbWarm} from './storage/idb'
import {ui} from './ui'
import {toast} from './ui/toast'
import './styles/main.css'

declare global {
    interface Window {
        /** 预加载窗口换成真实地址并启动（Electron 标签页管理调用） */
        __initializeApp?: (loadHash: string) => Promise<void>
    }
}

function cacheScopesFor(path: string): readonly CacheScope[] | undefined {
    if (path.startsWith('/single/dialog/')) {
        return ['core', 'dialog']
    }
    if (path.startsWith('/single/task/')) {
        return ['core', 'task', 'dialog']
    }
    return undefined
}

/** 提前触发目标路由对应的懒加载分包下载，和读缓存并行（不触发路由守卫） */
function preloadRouteChunks(path: string): Promise<unknown> {
    const loads: Promise<unknown>[] = []
    for (const record of router.resolve(path).matched) {
        if (!record.components) {
            continue
        }
        for (const component of Object.values(record.components)) {
            if (typeof component === 'function') {
                loads.push((component as () => Promise<unknown>)().catch(() => {}))
            }
        }
    }
    return Promise.all(loads)
}

/** 预加载窗口空闲时预热常用独立页分包与 IndexedDB 连接 */
function warmPreload(): void {
    const run = () => {
        idbWarm()
        void Promise.all([
            import('./shell/SingleShell.vue'),
            import('./dialog/SingleDialogPage.vue'),
            import('./task/SingleTaskPage.vue'),
        ]).catch(() => {})
    }
    if ('requestIdleCallback' in window) {
        window.requestIdleCallback(run, {timeout: 1500})
    } else {
        setTimeout(run, 150)
    }
}

async function start(targetPath?: string): Promise<void> {
    const app = createApp(App).use(createPinia())
    setupSafeArea()
    setupKeyboard()
    setupWindowActive()
    setupApi()
    setupLinks()
    setupNewWindowClick()
    setupClickOrigin()
    setupLifecycle()
    setupElectronShell()
    setupAppShell()
    setupBack()
    setupSharedWebView()
    const path = targetPath ?? `/${currentPath()}`
    const [cleared] = await Promise.all([
        initSession(cacheScopesFor(path)),
        initWindowTitleBar(),
        preloadRouteChunks(path),
    ])
    if (targetPath) {
        await router.replace(targetPath)
    }
    app.use(router).use(ui).mount('#app')
    void restoreSettingStack()
    startRealtime()
    void setupVConsole()
    if (cleared) {
        toast.success($L('清除成功'))
    }
}

function currentPath(): string {
    return window.location[isHashRouter ? 'hash' : 'pathname'].replace(/^[#/\s]+/, '')
}

/** Electron 预加载池固定用 `#/preload` 挂起（即使远程开发服走 history 路由也会带 hash） */
function isPreloadPath(): boolean {
    return currentPath() === 'preload' || window.location.hash.replace(/^[#/\s]+/, '') === 'preload'
}

async function serverHost(): Promise<string> {
    if (hasServer()) {
        return new URL(apiUrl('../')).host
    }
    const cached = await idbGet('cacheServerUrl')
    return cached ? new URL(cached).host : ''
}

let preloadReady: Promise<boolean> | null = null

async function prepareBootstrap(): Promise<boolean> {
    try {
        await loadLanguage()
    } catch (error) {
        console.warn('[i18n]', error)
    }
    // App 里要等壳注入桥，否则原生能力全部不可用
    if (!await waitAppBridge()) {
        document.getElementById('app')!.textContent = $L('加载失败，请重启软件')
        return false
    }
    return true
}

/**
 * 预加载窗口换成真实地址：外部站点整页打开，本服务器的地址并行加载分包与缓存后切路由挂载
 */
async function initializeApp(loadHash: string): Promise<void> {
    if (preloadReady && !await preloadReady) {
        return
    }
    let target = loadHash
    if (/^https?:\/\//i.test(target)) {
        const url = new URL(target)
        if (url.host !== await serverHost() && url.host !== window.location.host) {
            window.location.href = target
            return
        }
        const cleaned = new URL(takeLaunchParams(url.href).url)
        target = isHashRouter && cleaned.hash ? cleaned.hash : cleaned.pathname + cleaned.search
    }
    await start(`/${target.replace(/^[#/\s]+/, '')}`)
}

async function bootstrap(): Promise<void> {
    if (isPreloadPath()) {
        window.__initializeApp = initializeApp
        preloadReady = prepareBootstrap().then(ok => {
            if (ok) {
                warmPreload()
            }
            return ok
        })
        return
    }
    if (!await prepareBootstrap()) {
        return
    }
    await start()
}

void bootstrap()
