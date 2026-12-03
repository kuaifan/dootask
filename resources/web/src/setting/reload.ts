/**
 * 竖屏在设置里刷新页面（切换语言、清除缓存）：刷新后浏览器历史 / App 层内历史接不上，侧滑返回没了上一页
 * 刷新前记个标记，启动后重建「应用 → 设置」两层：原地换成应用，再不播放动画地进入设置，返回、侧滑都回到应用
 */
import {goForwardQuietly} from '@/app/navigation'
import {router} from '@/app/router'
import {windowState} from '@/app/window-state'
import {reloadPage} from '@/platform/page'
import {tabLocation} from '@/shell/tabs'

const KEY = 'settingReload'

function inSetting(): boolean {
    return String(router.currentRoute.value.name ?? '').startsWith('manage-setting')
}

export function reloadFromSetting(): void {
    if (windowState.portrait && inSetting()) {
        sessionStorage.setItem(KEY, '1')
    }
    reloadPage()
}

/** 启动挂载后调用：有标记且还在设置里时重建两层 */
export async function restoreSettingStack(): Promise<void> {
    if (!sessionStorage.getItem(KEY)) {
        return
    }
    sessionStorage.removeItem(KEY)
    await router.isReady()
    if (!windowState.portrait || !inSetting()) {
        return
    }
    await router.replace(tabLocation('application'))
    goForwardQuietly({name: 'manage-setting'})
}
