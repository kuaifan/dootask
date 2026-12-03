/**
 * 设置菜单的点击：子页跳转，以及隐私政策、版本信息、清除缓存、退出登录这几个动作
 */
import {computed, type ComputedRef} from 'vue'
import {clearCacheOnNextLaunch} from '@/app/cache'
import {goForward} from '@/app/navigation'
import {openWindow} from '@/app/open'
import {signOut} from '@/app/session'
import {$L} from '@/i18n'
import {appModule} from '@/platform/app'
import {isApp, isElectron} from '@/platform/env'
import {apiUrl, isOfficialServer} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import {useVersionStore} from '@/system/version'
import {dialog} from '@/ui/dialog'
import {useUserStore} from '@/user/store'
import {isSettingAction, type SettingMenuContext, type SettingPath} from './menu'
import {reloadFromSetting} from './reload'
import {serverInfo} from './server-info'

export function useSettingMenuContext(): ComputedRef<SettingMenuContext> {
    const user = useUserStore()
    const version = useVersionStore()
    const official = isApp && isOfficialServer()
    return computed(() => ({
        isAdmin: user.isAdmin,
        keyboard: isElectron || isApp,
        appWindow: isElectron,
        official,
        clientNewVersion: version.clientNewVersion,
    }))
}

/** 客户端版本：App 里带上 App 自己的构建号 */
export function clientVersion(): string {
    const version = window.systemInfo.version
    return isApp ? `${version} (${appModule('eeui')?.getLocalVersion() ?? ''})` : version
}

function showVersionInfo() {
    const lines = [
        `${$L('服务器')}: ${new URL(apiUrl('../')).host}`,
        `${$L('服务器版本')}: ${serverInfo.version ? `v${serverInfo.version}` : $L('获取失败')}`,
        `${$L('客户端版本')}: v${clientVersion()}`,
    ]
    void dialog.info({title: $L('版本信息'), content: lines.join('<br>')})
}

export function openSetting(path: SettingPath): void {
    if (!isSettingAction(path)) {
        if (path === 'version' && useVersionStore().clientNewVersion) {
            runCommand('client.update')
            return
        }
        goForward({name: `manage-setting-${path}`})
        return
    }
    switch (path) {
        case 'privacy':
            openWindow(apiUrl('privacy'))
            return
        case 'version-show':
            showVersionInfo()
            return
        case 'clearCache':
            void dialog.confirm({
                title: $L('清除缓存'),
                content: $L('你确定要清除缓存吗？'),
                onOk: () => clearCacheOnNextLaunch('handle').then(reloadFromSetting),
            })
            return
        case 'logout':
            void dialog.confirm({
                title: $L('退出登录'),
                content: $L('你确定要登出系统吗？'),
                okType: 'danger',
                onOk: () => signOut(false),
            })
    }
}
