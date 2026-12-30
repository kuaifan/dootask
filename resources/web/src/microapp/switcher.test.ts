import {describe, expect, it} from 'vitest'
import type {MicroAppMenu} from './menus'
import {mergeSwitcherApps, SWITCHER_LIMIT, type RunningApp} from './switcher'

function menu(name: string, location: MicroAppMenu['location'] | null = 'application'): MicroAppMenu {
    const [id = '', key = ''] = name.split(':')
    return {id, key, name, label: `${name} 名称`, icon: `${name}.svg`, url: 'x', presentation: 'page', chrome: 'default', popout: true, external: false, badge_clear_on_open: false, custom: false, origins: [], categories: [], ...location ? {location} : {}}
}

function running(name: string, lastOpenAt: number): RunningApp {
    const [id = '', key = ''] = name.split(':')
    return {name, id, key, title: `${name} 标题`, lastOpenAt}
}

describe('mergeSwitcherApps', () => {
    it('正在运行的在前（最近打开的排前面），再补最近打开的，不含当前应用、不重复', () => {
        const menus = ['a:1', 'b:1', 'c:1', 'd:1'].map(name => menu(name))
        const list = mergeSwitcherApps([running('a:1', 1), running('b:1', 3), running('cur:1', 9)], ['c:1', 'b:1', 'cur:1', 'd:1'], menus, 'cur:1')
        expect(list.map(app => [app.name, app.running])).toEqual([['b:1', true], ['a:1', true], ['c:1', false], ['d:1', false]])
        expect(list[0]).toMatchObject({title: 'b:1 标题', icon: 'b:1.svg'})
        expect(list[2]).toMatchObject({title: 'c:1 名称', id: 'c', key: '1'})
    })

    it('最近打开的只认还在菜单里、有入口位置的', () => {
        const list = mergeSwitcherApps([], ['gone:1', 'hidden:1', 'a:1'], [menu('a:1'), menu('hidden:1', null)], 'x:1')
        expect(list.map(app => app.name)).toEqual(['a:1'])
    })

    it(`最多 ${SWITCHER_LIMIT} 个`, () => {
        const names = Array.from({length: 30}, (_, index) => `app${index}:1`)
        const list = mergeSwitcherApps([running('r:1', 1)], names, names.map(name => menu(name)), 'x:1')
        expect(list).toHaveLength(SWITCHER_LIMIT)
        expect(list[0]?.name).toBe('r:1')
    })
})
