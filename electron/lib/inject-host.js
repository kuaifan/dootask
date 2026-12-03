/**
 * 应用窗口里外部应用（external）的注入通道（docs/microapp-window/contract.md 第 6.2 节）
 *
 * - 外部页面的 preload（electron-inject-preload.js）注入 window.__dootaskHost，消息发到这里
 * - 每个外部标签上叠一个透明的宿主视图，加载 DooTask 的 /single/apps-inject/:name，由它跑协议会话、弹选人和确认框
 * - 只转发 origin 和应用登记一致的页面发来的消息；发给页面前也再核对一次 origin（页面可能已经跳走）
 * - 宿主视图平时隐藏：有弹窗时铺满标签，只有轻提示时只占顶部一条，不挡页面操作
 */

const path = require('path')
const os = require('os')
const { ipcMain, WebContentsView } = require('electron')

/** 只有轻提示时宿主视图占的高度 */
const TOAST_BAND_HEIGHT = 120

/** 宿主视图 webContents id → 外部标签的 view */
const hostOwners = new Map()

/** 外部标签 webContents id → 外部标签的 view */
const injectTabs = new Map()

/**
 * 页面地址的 origin 是否在应用登记的范围内
 * @param {WebContentsView} tabView
 * @param {string} url
 */
function originAllowed(tabView, url) {
    try {
        return tabView.injectHost.origins.includes(new URL(url).origin)
    } catch (e) {
        return false
    }
}

/**
 * 外部标签的 webPreferences：注入专用 preload，隔离上下文、沙箱
 */
function tabWebPreferences() {
    return {
        preload: path.join(__dirname, '..', 'electron-inject-preload.js'),
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
    }
}

/**
 * 给外部标签创建宿主视图（还没加到窗口上，由 mount 加）
 * @param {WebContentsView} tabView
 * @param {{hostUrl: string, origins: string[]}} inject hostUrl 为宿主页的完整地址
 */
function create(tabView, inject) {
    const hostView = new WebContentsView({
        webPreferences: {
            preload: path.join(__dirname, '..', 'electron-preload.js'),
            nodeIntegration: true,
            contextIsolation: true,
        },
    })
    hostView.setBackgroundColor('#00000000')
    hostView.setVisible(false)
    const ua = hostView.webContents.session.getUserAgent() || hostView.webContents.getUserAgent()
    hostView.webContents.setUserAgent(ua + " SubTaskWindow/" + process.platform + "/" + os.arch() + "/1.0")

    tabView.injectHost = {
        view: hostView,
        origins: inject.origins.filter(origin => typeof origin === 'string' && origin),
        mode: 'hidden',
        ready: false,
        queue: [],
    }
    hostOwners.set(hostView.webContents.id, tabView)
    injectTabs.set(tabView.webContents.id, tabView)

    const hostId = hostView.webContents.id
    const tabId = tabView.webContents.id
    hostView.webContents.on('destroyed', () => hostOwners.delete(hostId))
    tabView.webContents.on('destroyed', () => {
        injectTabs.delete(tabId)
        destroy(tabView)
    })

    hostView.webContents.loadURL(inject.hostUrl).catch(() => {})
}

/**
 * 按标签位置、是否当前标签和显示方式摆放宿主视图
 * @param {WebContentsView} tabView
 * @param {boolean} active 是否当前标签
 */
function layout(tabView, active) {
    const host = tabView.injectHost
    if (!host || host.view.webContents.isDestroyed()) {
        return
    }
    const bounds = tabView.getBounds()
    const visible = active && host.mode !== 'hidden'
    if (visible) {
        host.view.setBounds(host.mode === 'toast' ? { ...bounds, height: Math.min(bounds.height, TOAST_BAND_HEIGHT) } : bounds)
    }
    host.view.setVisible(visible)
}

/**
 * 把宿主视图加到窗口上（叠在外部标签上面）
 * @param {BrowserWindow} win
 * @param {WebContentsView} tabView
 */
function mount(win, tabView) {
    const host = tabView.injectHost
    if (host && !host.view.webContents.isDestroyed()) {
        win.contentView.addChildView(host.view)
    }
}

/**
 * 从窗口上移下宿主视图（标签拆分、合并前）
 * @param {BrowserWindow} win
 * @param {WebContentsView} tabView
 */
function unmount(win, tabView) {
    const host = tabView.injectHost
    if (host && !win.isDestroyed()) {
        win.contentView.removeChildView(host.view)
    }
}

/**
 * 关闭宿主视图
 * @param {WebContentsView} tabView
 */
function destroy(tabView) {
    const host = tabView.injectHost
    if (!host) {
        return
    }
    tabView.injectHost = null
    if (!host.view.webContents.isDestroyed()) {
        host.view.webContents.close()
    }
}

/**
 * 关闭类请求的发送者换成对应的外部标签：宿主视图发来的就是要关它所在的标签
 * @param {number} senderId
 * @returns {number}
 */
function tabIdOf(senderId) {
    return hostOwners.get(senderId)?.webContents.id ?? senderId
}

/**
 * 关闭标签前要问的 webContents：外部标签问宿主视图（应用登记的关闭前询问在那里）
 * @param {WebContentsView} tabView
 */
function closeTarget(tabView) {
    const host = tabView.injectHost
    return host && !host.view.webContents.isDestroyed() ? host.view.webContents : tabView.webContents
}

/**
 * 广播时也要发给宿主视图（主题、语言等变化）
 * @param {WebContentsView} tabView
 */
function hostContents(tabView) {
    const host = tabView.injectHost
    return host && !host.view.webContents.isDestroyed() ? host.view.webContents : null
}

/**
 * @param {{relayout: (tabView: WebContentsView) => void}} context
 */
function registerIPC(context) {
    /**
     * 外部页面 → 宿主视图；宿主页还没就绪时先排队
     */
    ipcMain.on('injectAppMessage', (event, message) => {
        const tabView = injectTabs.get(event.sender.id)
        if (!tabView?.injectHost || typeof message !== 'string' || !originAllowed(tabView, event.sender.getURL())) {
            return
        }
        const host = tabView.injectHost
        if (host.ready) {
            host.view.webContents.send('injectAppMessage', message)
        } else {
            host.queue.push(message)
        }
    })

    /**
     * 宿主页就绪：把排队的消息发过去
     */
    ipcMain.on('injectHostReady', (event) => {
        const host = hostOwners.get(event.sender.id)?.injectHost
        if (!host) {
            return
        }
        host.ready = true
        host.queue.splice(0).forEach(message => host.view.webContents.send('injectAppMessage', message))
    })

    /**
     * 宿主视图 → 外部页面
     */
    ipcMain.on('injectHostMessage', (event, message) => {
        const tabView = hostOwners.get(event.sender.id)
        const contents = tabView?.webContents
        if (!contents || contents.isDestroyed() || typeof message !== 'string' || !originAllowed(tabView, contents.getURL())) {
            return
        }
        contents.executeJavaScript(`window.__dootaskReceive && window.__dootaskReceive(${JSON.stringify(message)})`, true).catch(() => {})
    })

    /**
     * 宿主视图的显示方式：hidden 隐藏、toast 只占顶部、full 铺满
     */
    ipcMain.on('injectHostOverlay', (event, mode) => {
        const tabView = hostOwners.get(event.sender.id)
        if (!tabView?.injectHost || !['hidden', 'toast', 'full'].includes(mode)) {
            return
        }
        tabView.injectHost.mode = mode
        context.relayout(tabView)
        if (mode === 'full') {
            tabView.injectHost.view.webContents.focus()
        } else {
            tabView.webContents.focus()
        }
    })
}

module.exports = {
    tabWebPreferences,
    create,
    layout,
    mount,
    unmount,
    destroy,
    tabIdOf,
    closeTarget,
    hostContents,
    registerIPC,
}
