/**
 * 移动端页面栈：根据 history 位置（vue-router 写在 history.state.position）推算本次导航是进入、返回还是替换
 */
import type {RouteLocationNormalizedLoaded} from 'vue-router'

export interface StackEntry {
    /** 渲染用 key，同一页面实例不变 */
    id: number
    /** history 位置 */
    position: number
    route: RouteLocationNormalizedLoaded
}

export type StackAction = 'push' | 'pop' | 'replace' | 'none'

export interface StackChange {
    entries: StackEntry[]
    action: StackAction
    /** 出栈的页面，最上面的在最后 */
    removed: StackEntry[]
}

let nextId = 1

export function createEntry(position: number, route: RouteLocationNormalizedLoaded): StackEntry {
    return {id: nextId++, position, route}
}

/** 同一个路由记录（只是参数或 query 变了）沿用原页面实例 */
export function sameRecord(a: RouteLocationNormalizedLoaded, b: RouteLocationNormalizedLoaded): boolean {
    return a.matched.at(-1) === b.matched.at(-1) && a.path === b.path
}

/**
 * sameLayer：原地替换时是否沿用原来那一层（默认同一路由记录才沿用；底栏各 Tab 间切换也沿用，层内 keep-alive 保留各 Tab 页状态）
 */
export function navigateStack(
    entries: StackEntry[],
    position: number,
    route: RouteLocationNormalizedLoaded,
    sameLayer: (a: RouteLocationNormalizedLoaded, b: RouteLocationNormalizedLoaded) => boolean = sameRecord,
): StackChange {
    const top = entries.at(-1)
    if (!top) {
        return {entries: [createEntry(position, route)], action: 'none', removed: []}
    }
    if (position > top.position) {
        return {entries: [...entries, createEntry(position, route)], action: 'push', removed: []}
    }
    if (position === top.position) {
        if (top.route.fullPath === route.fullPath) {
            return {entries: [...entries.slice(0, -1), {...top, route}], action: 'none', removed: []}
        }
        if (sameLayer(top.route, route)) {
            return {entries: [...entries.slice(0, -1), {...top, route}], action: 'replace', removed: []}
        }
        return {entries: [...entries.slice(0, -1), createEntry(position, route)], action: 'replace', removed: [top]}
    }
    // 返回：目标位置已在栈里且是同一地址就复用（保留滚动位置和页面状态），否则新建
    const kept = entries.filter(entry => entry.position < position)
    const existing = entries.find(entry => entry.position === position)
    const target = existing && existing.route.fullPath === route.fullPath ? {...existing, route} : createEntry(position, route)
    const removed = entries.filter(entry => entry.position > position || (entry.position === position && entry !== existing))
    if (existing && target.id !== existing.id) {
        removed.unshift(existing)
    }
    return {entries: [...kept, target], action: 'pop', removed}
}
