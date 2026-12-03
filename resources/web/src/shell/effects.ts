/**
 * 主框架挂载期间的全局效果（ManageLayout 里调一次）
 * - 用户被要求改密码时跳到改密码页
 * - 管理员检查服务端新版本，非管理员清掉
 * - 系统关闭日历时不能停在日历页
 * - 收到系统升级推送时提示
 * - 客户端角标；Electron 下载窗口跟随主题
 * - Electron 主窗口执行子窗口、桥接页转来的命令，执行深度链接带来的命令（main-command.ts）
 */
import {onMounted, onScopeDispose, watch} from 'vue'
import {useRoute} from 'vue-router'
import {goForward} from '@/app/navigation'
import {$L, languageName} from '@/i18n'
import {electronRequest} from '@/platform/electron'
import {isElectron} from '@/platform/env'
import {onSocket} from '@/realtime/socket'
import {useFunctionsStore} from '@/system/functions'
import {themeName} from '@/system/theme'
import {useVersionStore} from '@/system/version'
import {notice} from '@/ui/toast'
import {useUserStore} from '@/user/store'
import {syncClientBadge} from './badges'
import {listenMainCommands, runLaunchCommand} from './main-command'

declare module '@/realtime/socket' {
    interface SocketMessages {
        systemUpdate: object
    }
}

/** 系统升级提示显示秒数 */
const SYSTEM_UPDATE_NOTICE = 10

export function useShellEffects(): void {
    const route = useRoute()
    const user = useUserStore()
    const functions = useFunctionsStore()
    const version = useVersionStore()

    watch([() => route.name, () => user.info.changepass], ([name, changepass]) => {
        if (changepass === 1 && name !== 'manage-setting-password') {
            goForward({name: 'manage-setting-password'})
        }
    }, {immediate: true})

    watch(() => user.isAdmin, isAdmin => {
        if (isAdmin) {
            void version.checkSystemUpdate()
        } else {
            version.systemNewVersion = ''
        }
    }, {immediate: true})

    watch(() => route.name === 'manage-calendar' && functions.disabled('calendar'), disabled => {
        if (disabled) {
            goForward({name: 'manage-dashboard'}, true)
        }
    }, {immediate: true})

    const offSystemUpdate = onSocket('systemUpdate', () => {
        notice.warning({
            title: $L('系统更新'),
            desc: $L('系统正在更新，期间可能短暂无法使用，稍后将自动恢复'),
            duration: SYSTEM_UPDATE_NOTICE,
        })
    })

    syncClientBadge()

    if (isElectron) {
        watch(themeName, theme => {
            electronRequest({action: 'updateDownloadWindow', language: languageName, theme}).catch(() => {})
        })
    }

    onScopeDispose(offSystemUpdate)
    onScopeDispose(listenMainCommands())
    // 命令由主框架里的各领域组件登记，挂载完再执行
    onMounted(runLaunchCommand)
}
