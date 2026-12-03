import {describe, expect, it} from 'vitest'
import type {RouteLocationNormalizedLoaded, RouteRecordNormalized} from 'vue-router'
import {navigateStack, type StackEntry} from './page-stack'

const records = new Map<string, RouteRecordNormalized>()
function route(path: string, query = ''): RouteLocationNormalizedLoaded {
    const name = path.replace(/\/\d+$/, '/:id')
    if (!records.has(name)) {
        records.set(name, {path: name} as RouteRecordNormalized)
    }
    return {path, fullPath: path + query, matched: [records.get(name)!]} as unknown as RouteLocationNormalizedLoaded
}

function run(steps: [number, RouteLocationNormalizedLoaded][]) {
    let entries: StackEntry[] = []
    const actions = []
    for (const [position, r] of steps) {
        const change = navigateStack(entries, position, r)
        entries = change.entries
        actions.push(change.action)
    }
    return {entries, actions, paths: entries.map(e => e.route.fullPath)}
}

describe('navigateStack', () => {
    it('进入与返回', () => {
        const {actions, paths} = run([[0, route('/home')], [1, route('/item/1')], [2, route('/item/2')], [1, route('/item/1')]])
        expect(actions).toEqual(['none', 'push', 'push', 'pop'])
        expect(paths).toEqual(['/home', '/item/1'])
    })

    it('返回时复用原页面实例', () => {
        let entries: StackEntry[] = navigateStack([], 0, route('/home')).entries
        const homeId = entries[0].id
        entries = navigateStack(entries, 1, route('/item/1')).entries
        const back = navigateStack(entries, 0, route('/home'))
        expect(back.entries[0].id).toBe(homeId)
        expect(back.removed.map(e => e.route.fullPath)).toEqual(['/item/1'])
    })

    it('一次后退多页', () => {
        const {actions, paths} = run([[0, route('/home')], [1, route('/item/1')], [2, route('/item/2')], [0, route('/home')]])
        expect(actions.at(-1)).toBe('pop')
        expect(paths).toEqual(['/home'])
    })

    it('替换：同一路由只换参数沿用实例，不同路由新建', () => {
        let entries: StackEntry[] = navigateStack([], 0, route('/home')).entries
        const id = entries[0].id
        const sameRecord = navigateStack(entries, 0, route('/home', '?tab=B'))
        expect(sameRecord.action).toBe('replace')
        expect(sameRecord.entries[0].id).toBe(id)
        entries = sameRecord.entries
        const other = navigateStack(entries, 0, route('/files'))
        expect(other.entries[0].id).not.toBe(id)
        expect(other.removed).toHaveLength(1)
    })

    it('返回到的位置在栈里是别的地址时新建', () => {
        let entries: StackEntry[] = navigateStack([], 0, route('/home')).entries
        entries = navigateStack(entries, 1, route('/item/1')).entries
        const change = navigateStack(entries, 0, route('/files'))
        expect(change.entries.map(e => e.route.fullPath)).toEqual(['/files'])
        expect(change.removed.map(e => e.route.fullPath)).toEqual(['/home', '/item/1'])
    })
})
