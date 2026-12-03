/**
 * 切换界面语言：语言包在启动时加载，切换后要整页刷新
 */
import {$L, type LanguageName, saveLanguage} from '@/i18n'
import {electronSend} from '@/platform/electron'
import {reloadPage} from '@/platform/page'
import {dialog} from '@/ui/dialog'

/** reload：刷新方式（设置里竖屏刷新后要补回页面栈，见 setting/reload.ts） */
export async function switchLanguage(language: LanguageName, reload = reloadPage): Promise<void> {
    if (!await dialog.confirm($L('切换语言需要刷新后生效，是否确定刷新？'))) {
        return
    }
    saveLanguage(language)
    // Electron 预先建好的空窗口还是旧语言，让主进程重建
    electronSend('recreatePreloadPool')
    reload()
}
