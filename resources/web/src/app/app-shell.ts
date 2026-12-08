/**
 * App 外壳事件
 * - 登录后：把服务器、用户告诉壳（initApp），上报设备信息，6 秒后注册推送别名；退出登录时移除推送别名（只在首页 WebView 做）
 * - 切到后台：截一张快照盖住页面（多任务界面不露出聊天内容）；回到前台：去掉快照、
 *   检查 IndexedDB（iOS 上连接可能已失效，失效就刷新页面）、重取安全区、每天第一次检查 App 更新（更新只在首页 WebView 查）
 * - 深链接（dootask:// 打开 App）跳到对应页面；点推送通知打开会话
 * - 原生子页面菜单、更新弹窗的文案用当前语言；关掉长按振动
 * - 竖屏有带遮罩的浮层（会话、任务弹窗、选人等）开着时锁住 WebView 整体滚动
 * 页面暂停 / 恢复见 platform/window-active.ts，新开页面见 links.ts，键盘见 platform/keyboard.ts，会议事件随会议模块
 */
import {watch} from 'vue'
import {post} from '@/api/client'
import {$L, languageName} from '@/i18n'
import {appModule, appSend, isAppFirstPage, lockAppScroll, setAppCallback, type AppDeviceInfo} from '@/platform/app'
import {isApp} from '@/platform/env'
import {reloadPage} from '@/platform/page'
import {refreshSafeArea} from '@/platform/safe-area'
import {apiUrl} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import {hasLayer, masked} from '@/ui/layer/stack'
import {idbCheck} from '@/storage/idb'
import {useUserStore} from '@/user/store'
import {checkAppUpdate} from './app-update'
import {goForward} from './navigation'
import {router} from './router'
import {windowState} from './window-state'

const SNAPSHOT_DELAY = 500
const POINTER_LOCK_CHECK_DELAY = 400
const PUSH_ALIAS_DELAY = 6000
const UPDATE_CHECK_DELAY = 3000

let appActive = true
let lastUpdateCheck = ''
let deactiveAt = 0
let snapshotTimer: ReturnType<typeof setTimeout> | undefined
let pointerCheckTimer: ReturnType<typeof setTimeout> | undefined

/** 设备名：安卓的 deviceName 为空，用型号（型号里不带品牌时前面加品牌） */
export function deviceName(info: Pick<AppDeviceInfo, 'brand' | 'model' | 'modelName' | 'deviceName' | 'systemName'>): string {
    if (info.systemName === 'Android') {
        return info.modelName.includes(info.brand) ? info.modelName : `${info.brand} ${info.model}`
    }
    return info.deviceName || info.modelName
}

function reportDevice() {
    appModule('eeui')?.getDeviceInfo(info => {
        if (info.status !== 'success') {
            return
        }
        post('users/device/edit', {
            device_name: deviceName(info),
            app_brand: info.brand,
            app_model: info.model,
            app_os: `${info.systemName} ${info.systemVersion}`,
        }, {checkNetwork: false}).catch(error => console.warn('[device]', error))
    })
}

function watchLogin() {
    const user = useUserStore()
    let aliasTimer: ReturnType<typeof setTimeout> | undefined
    watch(() => user.userId, userId => {
        clearTimeout(aliasTimer)
        if (userId <= 0) {
            appSend('delUmengAlias')
            return
        }
        appSend('initApp', {
            apiUrl: apiUrl(''),
            userid: userId,
            token: user.token,
            language: languageName,
            userAgent: navigator.userAgent,
        })
        reportDevice()
        aliasTimer = setTimeout(() => appSend('setUmengAlias'), PUSH_ALIAS_DELAY)
    }, {immediate: true})
}

function dailyUpdateCheck() {
    if (!isAppFirstPage()) {
        return
    }
    const today = new Date().toDateString()
    if (lastUpdateCheck !== today) {
        lastUpdateCheck = today
        void checkAppUpdate()
    }
}

function clearStaleBodyPointerLock() {
    clearTimeout(pointerCheckTimer)
    pointerCheckTimer = setTimeout(() => {
        if (appActive && !hasLayer() && document.body.style.pointerEvents === 'none') {
            console.warn('[app-shell] clearing stale body pointer-events: none')
            document.body.style.pointerEvents = ''
        }
    }, POINTER_LOCK_CHECK_DELAY)
}

function onActive() {
    appActive = true
    clearTimeout(snapshotTimer)
    const backgroundMs = deactiveAt > 0 ? Math.max(0, Date.now() - deactiveAt) : 0
    deactiveAt = 0
    const start = Date.now()
    void idbCheck().then(ok => {
        const costMs = Date.now() - start
        if (!ok) {
            console.warn('[app-shell] active idbCheck failed, reloading', {backgroundMs, costMs})
            reloadPage()
            return
        }
        if (backgroundMs >= 5000 || costMs >= 500) {
            console.info('[app-shell] active recovered', {backgroundMs, costMs})
        }
        appModule('webview')?.hideSnapshot()
        clearStaleBodyPointerLock()
        refreshSafeArea()
        dailyUpdateCheck()
    })
}

function onDeactive() {
    appActive = false
    deactiveAt = Date.now()
    clearTimeout(snapshotTimer)
    clearTimeout(pointerCheckTimer)
    snapshotTimer = setTimeout(() => {
        if (appActive) {
            return
        }
        console.info('[app-shell] deactive -> createSnapshot')
        appModule('webview')?.createSnapshot(ok => {
            if (ok && !appActive) {
                appModule('webview')?.showSnapshot()
            }
        })
    }, SNAPSHOT_DELAY)
}

function onNotificationClick({dialog_id: dialogId = 0, msg_id: msgId = 0}: {dialog_id?: number, msg_id?: number}) {
    if (!(Number(dialogId) > 0) || useUserStore().userId <= 0) {
        return
    }
    // 从会话返回时回到消息列表
    if (router.currentRoute.value.name !== 'manage-messenger') {
        goForward({name: 'manage-messenger'})
    }
    if (Number(msgId) > 0) {
        runCommand('dialog.locate', {dialogId: Number(dialogId), msgId: Number(msgId)})
    } else {
        runCommand('dialog.open', Number(dialogId))
    }
}

function lockScrollUnderLayers() {
    let unlock: (() => void) | null = null
    watch(() => masked.value && windowState.portrait, locked => {
        unlock?.()
        unlock = locked ? lockAppScroll() : null
    })
}

function saveLabels() {
    const eeui = appModule('eeui')
    const labels: Record<string, string> = {
        languageWebBack: $L('后退'),
        languageWebForward: $L('前进'),
        languageWebBrowser: $L('浏览器打开'),
        languageWebRefresh: $L('刷新'),
        updateDefaultTitle: $L('APP 新版本'),
    }
    for (const [key, value] of Object.entries(labels)) {
        eeui?.setCachesString(key, value, 0)
    }
}

export function setupAppShell(): void {
    if (!isApp) {
        return
    }
    if (isAppFirstPage()) {
        watchLogin()
        setTimeout(dailyUpdateCheck, UPDATE_CHECK_DELAY)
    }
    setAppCallback('__onAppActive', onActive)
    setAppCallback('__onAppDeactive', onDeactive)
    setAppCallback('__handleLink', path => goForward(path.startsWith('/') ? path : `/${path}`))
    setAppCallback('__onNotificationClick', onNotificationClick)

    setTimeout(() => {
        if (appActive) {
            appModule('webview')?.hideSnapshot()
        }
    }, SNAPSHOT_DELAY)

    appModule('webview')?.setHapticBackEnabled(false)
    saveLabels()
    lockScrollUnderLayers()
}
