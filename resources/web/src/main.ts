// 必须第一个导入：地址栏带来的语言要在 i18n 加载前写进本地设置
import './app/launch'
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
import {idbGet} from './storage/idb'
import {ui} from './ui'
import {toast} from './ui/toast'
import './styles/main.css'

declare global {
    interface Window {
        /** 预加载窗口换成真实地址并启动（Electron 标签页管理调用） */
        __initializeApp?: (loadHash: string) => Promise<void>
    }
}

async function start(): Promise<void> {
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
    const [cleared] = await Promise.all([initSession(), initWindowTitleBar()])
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

async function serverHost(): Promise<string> {
    if (hasServer()) {
        return new URL(apiUrl('../')).host
    }
    const cached = await idbGet('cacheServerUrl')
    return cached ? new URL(cached).host : ''
}

/**
 * 预加载窗口换成真实地址：外部站点整页打开，本服务器的地址进路由
 * 路由创建时就记下了 /preload，要在挂载前先导航过去，挂载时才不会回到 /preload
 */
async function initializeApp(loadHash: string): Promise<void> {
    let target = loadHash
    if (/^https?:\/\//i.test(target)) {
        const url = new URL(target)
        if (url.host !== await serverHost() && url.host !== window.location.host) {
            window.location.href = target
            return
        }
        target = isHashRouter && url.hash ? url.hash : url.pathname + url.search
    }
    await router.replace(`/${target.replace(/^[#/\s]+/, '')}`)
    await start()
}

async function bootstrap(): Promise<void> {
    try {
        await loadLanguage()
    } catch (error) {
        console.warn('[i18n]', error)
    }
    // App 里要等壳注入桥，否则原生能力全部不可用
    if (!await waitAppBridge()) {
        document.getElementById('app')!.textContent = $L('加载失败，请重启软件')
        return
    }
    if (currentPath() === 'preload') {
        window.__initializeApp = initializeApp
        return
    }
    await start()
}

void bootstrap()
