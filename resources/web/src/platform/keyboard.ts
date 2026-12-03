/**
 * App 软键盘：状态来自壳的 __onKeyboardStatus；不在 App 里时状态不变、操作为空
 * - 键盘避让（弹出时抬起 WebView）默认开；顶部的搜索框聚焦时关掉，免得整页被顶上去
 * - 键盘还在时恢复避让，页面会先被抬起再随键盘落下（底栏闪一下），所以等键盘收起再恢复
 * - 键盘弹出期间开启摇一摇撤销输入，收起后关掉
 */
import {reactive} from 'vue'
import {appModule, setAppCallback} from './app'
import {isApp} from './env'

export const keyboard = reactive({show: false, height: 0})

const avoid = {target: true, applied: true}

function applyAvoid() {
    if (avoid.applied === avoid.target) {
        return
    }
    avoid.applied = avoid.target
    appModule('webview')?.setKeyboardAvoid(avoid.target)
}

export function setupKeyboard(): void {
    if (!isApp) {
        return
    }
    setAppCallback('__onKeyboardStatus', event => {
        keyboard.show = event.keyboardType === 'show'
        keyboard.height = event.keyboardHeight
        const eeui = appModule('eeui')
        if (keyboard.show) {
            eeui?.shakeToEditOn()
        } else {
            eeui?.shakeToEditOff()
            applyAvoid()
        }
    })
}

export function hideKeyboard(): void {
    appModule('eeui')?.keyboardHide()
}

export function setKeyboardAvoid(enabled: boolean): void {
    avoid.target = enabled
    if (enabled && keyboard.show) {
        return
    }
    applyAvoid()
}
