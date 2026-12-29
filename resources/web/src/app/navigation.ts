/**
 * 页面跳转：业务代码统一用 goForward / goBack，不直接用 router.push
 * - 地址：带 / 的是路径；本服务器的完整地址转成路径；外部地址整页打开
 * - Electron 子窗口里跳转：交给主窗口跳并激活主窗口
 * - 前进到的正是上一页时改为后退（仅竖屏 / 移动端页面栈，桌面端无页面栈一律照常前进），免得两个页面互相打开越叠越深（如任务页 ↔ 任务讨论、会话 ↔ 应用页）：
 *   地址完全相同，或同一路径且目标不带参数；目标带别的参数（如定位到某条消息）时照常前进；
 *   进入当前页后历史有前进记录或条数已变，或当前微应用 iframe 已跳转 / 达到浏览器历史上限（50 条）无法确认未跳转时照常前进：iframe 换页会加进浏览器历史，后退只会退应用里的页
 * - 返回：应用内有上一页就后退，没有（直接打开的深链接）就回首页（管理页里直接回仪表盘，不卸载外壳）；App 共享 WebView 里按层内历史后退，上层到底时退出本层（shared-webview/shell.ts）
 * - 往上一级走（如文件夹面包屑）：goBackTo 在历史里找到那一页就一次后退多步；找不到用 replaceBack 原地替换，移动端页面栈按返回播放动画
 */
import type {RouteLocationRaw} from 'vue-router'
import {env} from '@/platform/env'
import {electronBroadcast, electronListen, electronSend} from '@/platform/electron'
import {apiUrl} from '@/platform/url'
import {isShellActive, shellCanGoBack, shellGoBack, shellLayerHistory} from '@/shared-webview/shell'
import {router} from './router'
import {windowState} from './window-state'

const CHANNEL = 'goForward'

export type NavigationTarget = RouteLocationRaw

/**
 * 字符串目标：路径、完整地址或路由名；外部地址返回 null（整页打开）
 */
export function resolveTarget(target: NavigationTarget, serverHost: string, currentHost: string): RouteLocationRaw | null {
    if (typeof target !== 'string') {
        return target
    }
    if (/^https?:\/\//i.test(target)) {
        const url = new URL(target)
        if (url.host !== serverHost && url.host !== currentHost) {
            return null
        }
        return url.pathname + url.search + url.hash
    }
    return target.includes('/') ? target : {name: target}
}

/** 上一页地址（history.state.back，可能带参数）是不是要去的页面：地址完全相同，或目标不带参数时路径相同 */
export function isBackPage(back: unknown, target: {path: string, fullPath: string, hasQuery: boolean}): boolean {
    if (typeof back !== 'string') {
        return false
    }
    return back === target.fullPath || (!target.hasQuery && back.split(/[?#]/)[0] === target.path)
}

/** 主流浏览器单标签页 window.history.length 上限，达到后 iframe 换页不再增大 length */
export const HISTORY_LIMIT = 50

/** 进入当前页时的浏览器历史条数，前面还有前进历史时记 null；iframe 换页会让条数变多 */
let arrivedLength: number | null = null

/** 登记「禁止 goForward 改为 router.back()」的检查（如当前微应用 iframe 已跳转或无法确认未跳转） */
const backBlockers = new Set<() => boolean>()

export function onForwardBackBlocked(check: () => boolean): () => void {
    backBlockers.add(check)
    return () => backBlockers.delete(check)
}

export interface ForwardBackCheck {
    replace: boolean
    portrait: boolean
    shellActive: boolean
    arrivedLength: number | null
    historyLength: number
    blocked: boolean
}

/**
 * 此次 goForward 能否在「目标正是上一页」时改为 router.back()：
 * - 仅竖屏 / 移动端页面栈需要防叠层（桌面端无页面栈，切导航 / 切应用一律照常前进）
 * - 原地替换、App 共享 WebView、历史有前进记录或条数已变、或被拦截时照常前进
 */
export function canTurnToBack(check: ForwardBackCheck): boolean {
    if (check.replace || !check.portrait || check.shellActive || check.blocked) {
        return false
    }
    return check.arrivedLength !== null && check.historyLength === check.arrivedLength
}

export function goForward(target: NavigationTarget, replace = false): void {
    if (env.isSubWindow) {
        electronBroadcast(CHANNEL, {target, replace})
        electronSend('mainWindowActive')
        return
    }
    const location = resolveTarget(target, new URL(apiUrl('../')).host, window.location.host)
    if (location === null) {
        if (replace) {
            window.location.replace(target as string)
        } else {
            window.location.href = target as string
        }
        return
    }
    const blocked = Array.from(backBlockers).some(check => check())
    if (canTurnToBack({
        replace,
        portrait: windowState.portrait,
        shellActive: isShellActive(),
        arrivedLength,
        historyLength: window.history.length,
        blocked,
    })) {
        const resolved = router.resolve(location)
        const target = {path: resolved.path, fullPath: resolved.fullPath, hasQuery: Object.keys(resolved.query).length > 0}
        if (isBackPage(router.options.history.state['back'], target)) {
            router.back()
            return
        }
    }
    const navigate = replace ? router.replace(location) : router.push(location)
    navigate.catch(error => console.warn('[router]', error))
}

/** 应用内是否有上一页 */
export function canGoBack(): boolean {
    if (isShellActive()) {
        return shellCanGoBack()
    }
    return router.options.history.state['back'] != null
}

export function goBack(): void {
    if (shellGoBack()) {
        return
    }
    if (canGoBack()) {
        router.back()
    } else {
        // 没有可退的历史：管理页里直接回仪表盘，不经根地址（经根地址会卸载重建整个外壳，转屏换成的任务弹窗等跟着丢）
        goForward(router.currentRoute.value.matched[0]?.name === 'manage' ? {name: 'manage-dashboard'} : '/', true)
    }
}

if (env.isMainWindow) {
    electronListen<{target: NavigationTarget, replace: boolean}>(CHANNEL, ({target, replace}) => goForward(target, replace))
}

/** 浏览器历史各位置（history.state.position）的地址，供一次后退多步时查找；刷新前的历史查不到 */
const visited = new Map<number, string>()

function historyPosition(): number {
    const position: unknown = router.options.history.state['position']
    return typeof position === 'number' ? position : 0
}

router.afterEach((to, _from, failure) => {
    if (failure) {
        return
    }
    const position = historyPosition()
    visited.set(position, to.fullPath)
    const atEnd = router.options.history.state['forward'] == null
    arrivedLength = atEnd ? window.history.length : null
    // 新进入的页面没有前进历史，后面记的都作废
    if (atEnd) {
        for (const key of visited.keys()) {
            if (key > position) {
                visited.delete(key)
            }
        }
    }
})

/**
 * 从近到远查下面的历史，返回后退到 target 要几步，查不到为 0
 * 只穿过 through 认可的页面，中间隔着别的页面（或查不到的历史）就停
 */
export function backSteps(below: readonly (string | undefined)[], target: string, through: (path: string) => boolean): number {
    for (const [index, path] of below.entries()) {
        if (path === target) {
            return index + 1
        }
        if (path === undefined || !through(path)) {
            return 0
        }
    }
    return 0
}

/** 当前页下面的历史，从近到远；App 共享 WebView 里只算本层，且要与浏览器历史对得上 */
function historyBelow(): (string | undefined)[] {
    const position = historyPosition()
    const layer = shellLayerHistory()
    const count = layer ? layer.length - 1 : position
    const list: (string | undefined)[] = []
    for (let step = 1; step <= count; step++) {
        const path = visited.get(position - step)
        list.push(layer && layer.at(-1 - step) !== path ? undefined : path)
    }
    return list
}

/**
 * 后退到下面历史里的 target（只穿过 through 认可的页面），移动端页面栈一起退掉中间几层
 * @returns false 为历史里没有，调用方另行处理
 */
export function goBackTo(target: RouteLocationRaw, through: (path: string) => boolean): boolean {
    if (env.isSubWindow) {
        return false
    }
    const steps = backSteps(historyBelow(), router.resolve(target).fullPath, through)
    if (steps === 0) {
        return false
    }
    router.go(-steps)
    return true
}

/** 下面连续几页都是 through 认可的页面 */
export function stepsThrough(through: (path: string) => boolean): number {
    const below = historyBelow()
    const index = below.findIndex(path => path === undefined || !through(path))
    return index === -1 ? below.length : index
}

/**
 * 移动端页面栈下一次切换的动画（按目标地址取用一次）：
 * back 为原地替换按返回播放，none 为前进、后退不播放
 */
let transitionHint: {path: string, kind: 'back' | 'none'} | null = null

/** 页面栈取用：这次切换到 fullPath 有没有指定动画 */
export function takeTransitionHint(fullPath: string): 'back' | 'none' | null {
    const hint = transitionHint
    transitionHint = null
    return hint?.path === fullPath ? hint.kind : null
}

/** 原地替换成 target，移动端页面栈按返回播放动画（往上一级走、但那一页不在历史里时） */
export function replaceBack(target: RouteLocationRaw): void {
    transitionHint = {path: router.resolve(target).fullPath, kind: 'back'}
    goForward(target, true)
}

/** 不播放动画地进入 target（如刷新后补回页面栈） */
export function goForwardQuietly(target: RouteLocationRaw): void {
    transitionHint = {path: router.resolve(target).fullPath, kind: 'none'}
    goForward(target)
}

/** 不播放动画地后退 steps 步（steps 须是 stepsThrough 查到的），等路由落地 */
export function goBackQuietly(steps: number): Promise<void> {
    const path = visited.get(historyPosition() - steps)
    if (path) {
        transitionHint = {path, kind: 'none'}
    }
    return new Promise(resolve => {
        const stop = router.afterEach(() => {
            stop()
            resolve()
        })
        router.go(-steps)
    })
}
