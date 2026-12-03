/**
 * ⌘ / Ctrl + 点击在独立窗口打开（任务、会话；应用由入口自己传 newWindow）
 * - 点击（甘特图任务条是 pointerup）的捕获阶段记下有没有按着，这次点击处理完（下一个宏任务）就清掉：打开命令在点击里同步读，不用每个入口传参
 * - Electron（主窗口、子窗口都行）和横屏浏览器（新标签）才算；App、竖屏网页照常打开
 * - Mac 上 Ctrl + 点击是右键菜单，不会触发 click，只有 ⌘ 起作用
 */
import {isApp, isElectron} from '@/platform/env'
import {windowState} from './window-state'

let pressed = false

function record(event: MouseEvent): void {
    pressed = event.metaKey || event.ctrlKey
    if (pressed) {
        setTimeout(() => {
            pressed = false
        })
    }
}

export function setupNewWindowClick(): void {
    window.addEventListener('pointerup', record, true)
    window.addEventListener('click', record, true)
}

/** 当前这次点击要在独立窗口打开 */
export function isNewWindowClick(): boolean {
    return pressed && !isApp && (isElectron || windowState.landscape)
}
