/**
 * 返回链：侧滑返回、安卓返回键、导航栏返回按钮共用
 * 顺序：最上层弹层（含通用菜单）→ 各页面登记的返回（微应用、文件夹上一级、清空搜索等，后登记的先处理）→ 路由后退
 * Tab 首页没有可返回的内容时，安卓 App 退回手机桌面；App 共享 WebView 里原生页上叠的 H5 层恒可返回（到底时退出本层）
 * 侧滑返回直接后退路由、不经过返回链，要确认的页面用 blockSwipeBack 暂时禁止侧滑
 */
import {closeTopLayer, hasLayer} from '@/ui/layer/stack'
import {goBack} from '@/app/navigation'
import {router} from '@/app/router'
import {onAppBackPressed} from '@/platform/app'
import {isShellUpperLayer} from '@/shared-webview/shell'
import {isTabRoute} from './tabs'

export interface BackHandler {
    /** 现在有没有要返回的内容 */
    active(): boolean
    back(): void
}

const handlers: BackHandler[] = []

/** 登记一段返回逻辑，返回撤销函数 */
export function onBackHandler(handler: BackHandler): () => void {
    handlers.push(handler)
    return () => {
        const index = handlers.indexOf(handler)
        if (index > -1) {
            handlers.splice(index, 1)
        }
    }
}

const swipeBlockers = new Set<() => boolean>()

/** 登记"现在不能侧滑返回"（如有未保存的修改，要走返回链确认），返回撤销函数 */
export function blockSwipeBack(blocked: () => boolean): () => void {
    swipeBlockers.add(blocked)
    return () => swipeBlockers.delete(blocked)
}

export function swipeBackBlocked(): boolean {
    return [...swipeBlockers].some(blocked => blocked())
}

function activeHandler(): BackHandler | undefined {
    return handlers.findLast(handler => handler.active())
}

/** 有没有可返回的内容（Tab 首页且什么都没开时没有） */
export function canBack(): boolean {
    return !isTabRoute(router.currentRoute.value) || isShellUpperLayer() || hasLayer() || !!activeHandler()
}

export function back(): void {
    if (closeTopLayer()) {
        return
    }
    const handler = activeHandler()
    if (handler) {
        handler.back()
        return
    }
    goBack()
}

let backBound = false

/** 在 App 桥接就绪后登记安卓返回键监听（避免模块加载早于桥注入导致注册丢失） */
export function setupBack(): void {
    if (backBound) {
        return
    }
    backBound = true
    onAppBackPressed(() => {
        if (!canBack()) {
            return false
        }
        back()
        return true
    })
}
