/**
 * Electron 外壳事件（每个窗口都接）
 * - 关闭窗口：先关最上层弹层，再问登记的关闭拦截（如未保存的修改），都没拦下才关窗口
 * - 主进程要打开下载窗口时（如开始下载）用当前语言和主题打开（主题变化同步给下载窗口在 shell/effects.ts）
 * - 截图快捷键：⌘ / Ctrl + Shift + 设置里的键，没设置时取消绑定
 * - 右键菜单、截图界面的文案用当前语言
 * 新窗口拦截见 links.ts，窗口聚焦 / 失焦见 platform/window-active.ts
 */
import {watch} from 'vue'
import {$L} from '@/i18n'
import {electronListen, electronSend, setElectronCallback} from '@/platform/electron'
import {isElectron, isMacOS} from '@/platform/env'
import {openDownloadWindow} from '@/shell/download-window'
import {keyboardSettings} from '@/system/keyboard'
import {closeTopLayer} from '@/ui/layer/stack'

/** 截图快捷键的完整组合，没设置时为空 */
export function screenshotAccelerator(key: string, mac = isMacOS): string {
    return key ? `${mac ? 'command' : 'ctrl'}+shift+${key}` : ''
}

const closeGuards = new Set<() => boolean>()

/**
 * 登记关闭窗口前的拦截：返回 true 表示拦下（之后要关由它自己 electronSend('windowDestroy')）；返回撤销函数
 */
export function onWindowClose(guard: () => boolean): () => void {
    closeGuards.add(guard)
    return () => closeGuards.delete(guard)
}

function menuLanguage() {
    return {
        copy: $L('复制'),
        back: $L('后退'),
        forward: $L('前进'),
        reload: $L('重新加载'),
        print: $L('打印'),
        openInBrowser: $L('在浏览器中打开'),
        openInDefaultBrowser: $L('默认浏览器打开'),
        saveImageAs: $L('图片存储为...'),
        copyImage: $L('复制图片'),
        copyEmailAddress: $L('复制电子邮件地址'),
        copyLinkAddress: $L('复制链接地址'),
        copyImageAddress: $L('复制图片地址'),
        moveToNewWindow: $L('将标签页移至新窗口'),
        closeTab: $L('关闭标签页'),
        closeOtherTabs: $L('关闭其他标签页'),
        closeTabsToRight: $L('关闭右侧标签页'),
        failedToSaveImage: $L('图片保存失败'),
        theImageFailedToSave: $L('图片无法保存'),
    }
}

function screenshotLanguage() {
    return {
        rect: $L('矩形'),
        ellipse: $L('椭圆'),
        arrow: $L('箭头'),
        brush: $L('画笔'),
        mosaic: $L('马赛克'),
        text: $L('添加文字'),
        undo: $L('撤销'),
        redo: $L('重做'),
        save: $L('保存'),
        cancel: $L('取消'),
        confirm: $L('完成并复制'),
        colorHint: $L('按 C 复制色值，Esc 取消'),
        permissionTitle: $L('需要屏幕录制权限'),
        permissionMessage: $L('截图需要开启「屏幕录制」权限，请在系统设置中勾选 DooTask 后重试。'),
        openSettings: $L('打开系统设置'),
    }
}

export function setupElectronShell(): void {
    if (!isElectron) {
        return
    }
    setElectronCallback('__onBeforeUnload', () => closeTopLayer() || [...closeGuards].some(guard => guard()))
    electronSend('registerCloseInterceptor')

    electronListen('openDownloadWindow', openDownloadWindow)

    watch(() => keyboardSettings.value.screenshot_key, key => {
        electronSend('bindScreenshotKey', {key: screenshotAccelerator(key)})
    }, {immediate: true})

    electronSend('setMenuLanguage', menuLanguage())
    electronSend('setScreenshotLanguage', screenshotLanguage())
}
