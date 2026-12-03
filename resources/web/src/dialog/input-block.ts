import {$L} from '@/i18n'
import type {Dialog} from './types'

/** 不能发言时代替输入框的提示（已是译文），空为可以发言；网页会话窗口和 App 原生会话页共用 */
export function inputBlockText(dialog: Dialog, isAdmin: boolean): string {
    // 员工只读对管理员同样生效，文案由服务端翻译好
    if (dialog.ai_readonly) {
        return dialog.ai_readonly
    }
    if (dialog.dialog_mute === 'close' && !isAdmin) {
        return $L('禁言发言')
    }
    return dialog.is_disable ? $L('此账号已停用') : ''
}
