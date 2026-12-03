/**
 * 网页里要开新窗口的链接（target=_blank、window.open）由客户端拦下来按 link-rules 分流
 * - Electron：__onBeforeOpenWindow 同步返回 true 表示已处理，false 交给主进程用系统浏览器打开
 * - App：__onCreateTarget
 * - 浏览器：不拦截，浏览器自己开新标签
 * 会议、邀请链接走站内命令；对应模块还没登记命令时用内置窗口打开
 * 另挂测试钩子 window.__openDeepLink（Playwright 直接打开深链页面）
 */
import {isApp, isElectron} from '@/platform/env'
import {setAppCallback} from '@/platform/app'
import {setElectronCallback} from '@/platform/electron'
import {apiUrl} from '@/platform/url'
import {runCommand} from '@/shell/commands'
import {openDootaskLink} from './dootask-link'
import {linkKind} from './link-rules'
import {downloadUrl, openExternal, openWindow} from './open'

/** 点链接时是否按着 Ctrl / ⌘（按着就交给系统浏览器） */
let modifier = false

/** 返回 false 表示要交给系统打开 */
function openLink(url: string): boolean {
    const kind = linkKind(url, new URL(apiUrl('../')).host, modifier)
    switch (kind.type) {
        case 'external':
            return false
        case 'download':
            downloadUrl(url)
            return true
        case 'meeting':
            if (!runCommand('meeting.joinLink', kind.meetingId)) {
                openWindow(url)
            }
            return true
        case 'invite':
            if (!runCommand('project.invite', kind.code)) {
                openWindow(url)
            }
            return true
        case 'window':
            openWindow(url)
            return true
    }
}

declare global {
    interface Window {
        /** 测试钩子：打开深链目录里的页面（dootask://link/<id>），返回是否跳转了 */
        __openDeepLink?: (id: string) => boolean
    }
}

export function setupLinks(): void {
    window.__openDeepLink = id => openDootaskLink(`dootask://link/${id}`)
    if (isElectron) {
        window.addEventListener('pointerdown', event => {
            modifier = event.ctrlKey || event.metaKey
        }, true)
        setElectronCallback('__onBeforeOpenWindow', ({url}) => openLink(url))
    } else if (isApp) {
        setAppCallback('__onCreateTarget', url => {
            if (!openLink(url)) {
                openExternal(url)
            }
        })
    }
}
