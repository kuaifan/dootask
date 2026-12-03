/**
 * Electron 下载内容窗口：用户菜单「下载内容」和 Ctrl+Alt+L 打开
 */
import {alertApiError} from '@/api/feedback'
import {languageName} from '@/i18n'
import {electronRequest} from '@/platform/electron'
import {themeName} from '@/system/theme'

export function openDownloadWindow(): void {
    electronRequest({action: 'openDownloadWindow', language: languageName, theme: themeName.value}).catch(alertApiError)
}
