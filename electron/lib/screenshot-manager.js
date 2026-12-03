const {
    app,
    BrowserWindow,
    clipboard,
    desktopCapturer,
    dialog,
    ipcMain,
    nativeImage,
    screen,
    shell,
    systemPreferences,
} = require('electron');
const fs = require('fs');
const path = require('path');

const IS_MAC = process.platform === 'darwin';

/** 网页端发来文案前的默认文案（简体中文），键与网页端 electron-shell.ts 的 screenshotLanguage() 一致 */
const DEFAULT_TEXT = {
    rect: '矩形',
    ellipse: '椭圆',
    arrow: '箭头',
    brush: '画笔',
    mosaic: '马赛克',
    text: '添加文字',
    undo: '撤销',
    redo: '重做',
    save: '保存',
    cancel: '取消',
    confirm: '完成并复制',
    colorHint: '按 C 复制色值，Esc 取消',
    permissionTitle: '需要屏幕录制权限',
    permissionMessage: '截图需要开启「屏幕录制」权限，请在系统设置中勾选 DooTask 后重试。',
    openSettings: '打开系统设置',
};

/** 记录是否已向系统申请过屏幕录制权限（electron-store 键） */
const PERMISSION_REQUESTED_KEY = 'screenshotPermissionRequested';

/**
 * 截图管理器（主进程）
 *
 * 1. 抓屏走渲染端 getUserMedia(chromeMediaSource: 'desktop') 取 GPU 帧；
 *    失败时退回主进程 thumbnail.toBitmap() 原始像素，全程不做 PNG 编码和 Base64 传输。
 * 2. 每个截图窗口只用一次：后台预热好再用，用完即销毁并预热下一个。
 *    macOS 下预热窗口以 opacity=0、1x1、不接收鼠标的状态 showInactive，截图时只切透明度，
 *    避免 show() 的系统缩放动画；一次性窗口也避免复用后第二次截图首次按下鼠标无效。
 * 3. 取消 / 完成立即生效。
 */
class ScreenshotManager {
    constructor(opts = {}) {
        this.mainWindow = opts.mainWindow || null;
        this.store = opts.store || null;
        this.logger = opts.logger || (() => {});
        this.win = null;
        this.readyPromise = null;
        this.capturing = false;
        this.showing = false;
        this.destroying = false;
        this.seq = 0;
        this.activeSeq = 0;
        this.currentDisplay = null;
        this.text = {...DEFAULT_TEXT};
        this.showTimer = null;
        this.warmTimer = null;

        this._bindIpc();
    }

    setMainWindow(mainWindow) {
        this.mainWindow = mainWindow || null;
    }

    /**
     * 设置截图界面文案（网页端按当前语言翻译好传入）
     */
    setLanguage(text) {
        this.text = {...DEFAULT_TEXT, ...text};
        if (this.win && !this.win.isDestroyed()) {
            this.win.webContents.send('screenshot:text', this.text);
        }
    }

    /**
     * 后台预热截图窗口，按快捷键时直接可用
     */
    warmUp() {
        if (this.destroying) return;
        this._ensureWindow().catch(() => {});
    }

    isFocused() {
        return !!(this.showing && this.win && !this.win.isDestroyed() && this.win.isFocused());
    }

    isVisible() {
        return !!(this.showing && this.win && !this.win.isDestroyed());
    }

    _matchSource(sources, display) {
        if (!sources || sources.length === 0) return null;
        if (sources.length === 1) return sources[0];
        const idStr = String(display.id);
        const exact = sources.find(s =>
            s.display_id === idStr || s.id.startsWith(`screen:${idStr}:`)
        );
        if (exact) return exact;
        const displays = screen.getAllDisplays();
        const idx = displays.findIndex(d => d.id === display.id);
        return sources[idx >= 0 && idx < sources.length ? idx : 0];
    }

    async _ensureWindow() {
        if (this.win && !this.win.isDestroyed() && this.readyPromise) {
            await this.readyPromise;
            return this.win;
        }

        const primary = screen.getPrimaryDisplay();
        const bounds = primary.bounds;

        const win = new BrowserWindow({
            title: 'DooTask Screenshot',
            x: bounds.x,
            y: bounds.y,
            width: IS_MAC ? 1 : bounds.width,
            height: IS_MAC ? 1 : bounds.height,
            useContentSize: true,
            show: false,
            opacity: IS_MAC ? 0 : 1,
            frame: false,
            transparent: true,
            backgroundColor: '#00000000',
            movable: false,
            minimizable: false,
            maximizable: false,
            fullscreenable: false,
            focusable: !IS_MAC,
            resizable: !IS_MAC,
            skipTaskbar: true,
            hiddenInMissionControl: true,
            hasShadow: false,
            roundedCorners: false,
            enableLargerThanScreen: true,
            alwaysOnTop: false,
            acceptFirstMouse: true,
            autoHideMenuBar: true,
            webPreferences: {
                preload: path.join(__dirname, '../render/screenshot/preload.js'),
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: false,
                backgroundThrottling: false,
            },
        });

        win.setMenuBarVisibility(false);
        if (IS_MAC && typeof win.setWindowButtonVisibility === 'function') {
            win.setWindowButtonVisibility(false);
        }

        win.on('close', (event) => {
            if (!this.destroying) {
                event.preventDefault();
                this.endCapture();
            }
        });

        win.on('closed', () => {
            if (this.win === win) {
                this.win = null;
                this.readyPromise = null;
                this.capturing = false;
                this.showing = false;
            }
        });

        win.webContents.on('render-process-gone', () => {
            if (this.win === win) {
                this.win = null;
                this.readyPromise = null;
                this.capturing = false;
                this.showing = false;
            }
        });

        this.win = win;
        const htmlPath = path.join(__dirname, '../render/screenshot/index.html');
        this.readyPromise = win.loadFile(htmlPath).then(() => {
            if (win.isDestroyed()) return;
            win.webContents.send('screenshot:text', this.text);
            if (IS_MAC) {
                // 预热时以不可见、不接收鼠标、不可聚焦的状态 showInactive，截图时只切透明度，不播系统缩放动画
                win.setIgnoreMouseEvents(true);
                win.setOpacity(0);
                win.showInactive();
            }
        });

        await this.readyPromise;
        return win;
    }

    async startCapture() {
        if (this.destroying) return;

        // 已在截图中：直接聚焦当前截图窗
        if (this.isVisible()) {
            this.win.moveTop();
            this.win.focus();
            this.win.webContents.focus();
            return;
        }
        if (this.capturing) return;
        this._clearWarmTimer();

        if (IS_MAC && !(await this._ensureScreenPermission())) {
            return;
        }

        this.capturing = true;
        const seq = ++this.seq;
        this.activeSeq = seq;

        try {
            const cursorPoint = screen.getCursorScreenPoint();
            const display = screen.getDisplayNearestPoint(cursorPoint);
            this.currentDisplay = display;

            // thumbnailSize=1x1 仅拿 sourceId，跳过昂贵的全屏 PNG 缩略图编码
            const [sources, win] = await Promise.all([
                desktopCapturer.getSources({
                    types: ['screen'],
                    thumbnailSize: { width: 1, height: 1 },
                }),
                this._ensureWindow(),
            ]);

            if (!this.capturing || this.activeSeq !== seq || !win || win.isDestroyed()) {
                return;
            }

            const source = this._matchSource(sources, display);
            if (!source) {
                throw new Error('No screen source available');
            }

            if (IS_MAC) {
                // 保持 opacity=0 状态先升到 screen-saver 层并铺满目标屏幕，避免任何可见缩放/闪烁
                win.setOpacity(0);
                win.setAlwaysOnTop(true, 'screen-saver');
                win.setVisibleOnAllWorkspaces(true, {
                    visibleOnFullScreen: true,
                    skipTransformProcessType: true,
                });
                win.setResizable(true);
                win.setBounds(display.bounds, false);
                win.setResizable(false);
            } else {
                win.setBounds(display.bounds);
            }

            // 超时兜底，防止异常情况下一直锁死 capturing 状态
            this._clearShowTimer();
            this.showTimer = setTimeout(() => {
                if (this.capturing && this.activeSeq === seq && !this.showing) {
                    this.logger('Screenshot capture timeout, cancelling');
                    this.endCapture();
                }
            }, 4000);

            win.webContents.send('screenshot:start', {
                seq,
                sourceId: source.id,
                display: {
                    id: display.id,
                    bounds: display.bounds,
                    scaleFactor: display.scaleFactor || 1,
                },
            });
        } catch (err) {
            this.logger('Screenshot startCapture error:', err);
            this.capturing = false;
            this._clearShowTimer();
        }
    }

    _showWindowForActiveCapture(seq) {
        if (!this.capturing || this.activeSeq !== seq || !this.win || this.win.isDestroyed()) {
            return;
        }
        this._clearShowTimer();

        const win = this.win;
        const display = this.currentDisplay || screen.getPrimaryDisplay();
        this.showing = true;

        if (IS_MAC) {
            if (typeof win.setWindowButtonVisibility === 'function') {
                win.setWindowButtonVisibility(false);
            }
            win.setFocusable(true);
            win.setIgnoreMouseEvents(false);
            // 只切透明度，不调用 show()，避免系统缩放动画；全局快捷键触发时应用未激活，要主动抢焦点
            win.setOpacity(1);
            win.moveTop();
            app.focus({ steal: true });
            win.focus();
            win.webContents.focus();
        } else {
            win.setAlwaysOnTop(true, 'screen-saver');
            if (process.platform !== 'win32') {
                win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
            }
            win.setBounds(display.bounds);
            win.show();
            // 多屏不同 DPI 下 show 之后再次校准 bounds，防止系统按旧屏缩放错位
            win.setBounds(display.bounds);
            win.focus();
            win.webContents.focus();
        }
    }

    endCapture() {
        this._clearShowTimer();
        this.capturing = false;
        this.showing = false;
        this.activeSeq = ++this.seq;

        const win = this.win;
        this.win = null;
        this.readyPromise = null;

        if (win && !win.isDestroyed()) {
            if (IS_MAC) {
                win.setOpacity(0);
                win.setIgnoreMouseEvents(true);
            } else {
                win.hide();
            }
            // 用完即销毁：释放整屏画布显存，也避免复用窗口导致下次首次按下鼠标无效
            win.destroy();
        }

        if (!this.destroying) {
            this._clearWarmTimer();
            this.warmTimer = setTimeout(() => {
                this.warmTimer = null;
                this.warmUp();
            }, 150);
        }
    }

    destroy() {
        this.destroying = true;
        this._clearShowTimer();
        this._clearWarmTimer();
        this.capturing = false;
        this.showing = false;
        this._unbindIpc();
        if (this.win && !this.win.isDestroyed()) {
            this.win.destroy();
        }
        this.win = null;
        this.readyPromise = null;
    }

    /**
     * macOS 屏幕录制权限：Electron 对从没申请过的情况也报 denied，
     * 所以先调一次抓屏接口让系统登记 DooTask 并弹出授权框；之前申请过还是没权限，再引导去系统设置
     */
    async _ensureScreenPermission() {
        const status = systemPreferences.getMediaAccessStatus('screen');
        if (status !== 'denied' && status !== 'restricted') {
            return true;
        }
        await desktopCapturer.getSources({types: ['screen'], thumbnailSize: {width: 1, height: 1}}).catch(() => {});
        if (systemPreferences.getMediaAccessStatus('screen') === 'granted') {
            return true;
        }
        if (this.store && !this.store.get(PERMISSION_REQUESTED_KEY)) {
            // 第一次申请：系统自己会弹授权框，不再叠加引导
            this.store.set(PERMISSION_REQUESTED_KEY, true);
            return false;
        }
        const {response} = await dialog.showMessageBox(this.mainWindow || undefined, {
            type: 'warning',
            title: this.text.permissionTitle,
            message: this.text.permissionMessage,
            buttons: [this.text.openSettings, this.text.cancel],
            defaultId: 0,
            cancelId: 1,
        });
        if (response === 0) {
            shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture').catch(() => {});
        }
        return false;
    }

    _clearShowTimer() {
        if (this.showTimer) {
            clearTimeout(this.showTimer);
            this.showTimer = null;
        }
    }

    _clearWarmTimer() {
        if (this.warmTimer) {
            clearTimeout(this.warmTimer);
            this.warmTimer = null;
        }
    }

    _formatSaveName() {
        const now = new Date();
        const pad = (n) => String(n).padStart(2, '0');
        return `DooTask-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.png`;
    }

    _bindIpc() {
        this._onReadyToShow = (event, seq) => {
            if (!this.win || event.sender !== this.win.webContents) return;
            this._showWindowForActiveCapture(seq);
        };

        this._onConfirm = (event, pngBytes) => {
            if (!this.win || event.sender !== this.win.webContents) return;
            try {
                if (pngBytes && pngBytes.byteLength > 0) {
                    const image = nativeImage.createFromBuffer(Buffer.from(pngBytes));
                    clipboard.writeImage(image);
                }
            } catch (err) {
                this.logger('Screenshot confirm clipboard error:', err);
            }
            this.endCapture();
        };

        this._onSave = async (event, pngBytes) => {
            if (!this.win || event.sender !== this.win.webContents) return;
            const buf = pngBytes && pngBytes.byteLength > 0 ? Buffer.from(pngBytes) : null;
            // 先隐藏置顶截图窗，避免系统保存对话框被 screen-saver 层遮挡
            this.endCapture();
            if (!buf) return;
            try {
                const { canceled, filePath } = await dialog.showSaveDialog(this.mainWindow || undefined, {
                    defaultPath: this._formatSaveName(),
                    filters: [{ name: 'PNG Image', extensions: ['png'] }],
                });
                if (!canceled && filePath) {
                    await fs.promises.writeFile(filePath, buf);
                }
            } catch (err) {
                this.logger('Screenshot save file error:', err);
            }
        };

        this._onCopyText = (event, payload) => {
            if (!this.win || event.sender !== this.win.webContents) return;
            const text = typeof payload === 'string' ? payload : payload?.text;
            const close = typeof payload === 'object' ? !!payload.close : false;
            if (text) {
                clipboard.writeText(String(text));
            }
            if (close) {
                this.endCapture();
            }
        };

        this._onCancel = (event) => {
            if (!this.win || event.sender !== this.win.webContents) return;
            this.endCapture();
        };

        this._onFallbackCapture = async (event, { displayId, width, height }) => {
            if (!this.win || event.sender !== this.win.webContents) return null;
            const displays = screen.getAllDisplays();
            const display = displays.find(d => d.id === displayId) || this.currentDisplay || screen.getPrimaryDisplay();
            const targetW = Math.max(1, Math.round(width || display.bounds.width * (display.scaleFactor || 1)));
            const targetH = Math.max(1, Math.round(height || display.bounds.height * (display.scaleFactor || 1)));

            const sources = await desktopCapturer.getSources({
                types: ['screen'],
                thumbnailSize: { width: targetW, height: targetH },
            });
            const source = this._matchSource(sources, display);
            if (!source) return null;

            const thumb = source.thumbnail;
            const size = thumb.getSize();
            if (!size.width || !size.height) return null;

            // 返回原始 BGRA 字节缓冲，彻底绕开主进程 PNG + Base64 编码开销
            const bitmap = thumb.toBitmap();
            return {
                width: size.width,
                height: size.height,
                bitmap,
            };
        };

        ipcMain.on('screenshot:ready-to-show', this._onReadyToShow);
        ipcMain.on('screenshot:confirm', this._onConfirm);
        ipcMain.on('screenshot:save', this._onSave);
        ipcMain.on('screenshot:copy-text', this._onCopyText);
        ipcMain.on('screenshot:cancel', this._onCancel);
        ipcMain.handle('screenshot:fallback-capture', this._onFallbackCapture);
    }

    _unbindIpc() {
        ipcMain.removeListener('screenshot:ready-to-show', this._onReadyToShow);
        ipcMain.removeListener('screenshot:confirm', this._onConfirm);
        ipcMain.removeListener('screenshot:save', this._onSave);
        ipcMain.removeListener('screenshot:copy-text', this._onCopyText);
        ipcMain.removeListener('screenshot:cancel', this._onCancel);
        ipcMain.removeHandler('screenshot:fallback-capture');
    }
}

module.exports = ScreenshotManager;
