import {describe, expect, it} from 'vitest'
import {buildMenus, diffApps, normalizeMenuItem, type InstalledApp} from './menus'

describe('diffApps', () => {
    it('得出卸载、更新、重装三种变化', () => {
        const prev: InstalledApp[] = [
            {id: 'a', version: '1.0', install_at: 't1'},
            {id: 'b', version: '1.0', install_at: 't1'},
            {id: 'c', version: '1.0', install_at: 't1'},
            {id: 'd', version: '1.0', install_at: 't1'},
        ]
        const next: InstalledApp[] = [
            {id: 'b', version: '1.1', install_at: 't2'},
            {id: 'c', version: '1.0', install_at: 't2'},
            {id: 'd', version: '1.0', install_at: 't1'},
            {id: 'e', version: '1.0', install_at: 't1'},
        ]
        expect(diffApps(prev, next)).toEqual([
            {type: 'uninstall', id: 'a'},
            {type: 'update', id: 'b'},
            {type: 'reinstall', id: 'c'},
        ])
    })

    it('首次加载（旧列表为空）没有变化', () => {
        expect(diffApps([], [{id: 'a'}])).toEqual([])
    })
})

describe('normalizeMenuItem', () => {
    it('key、url 缺一项或位置不对的不要', () => {
        expect(normalizeMenuItem({location: 'application', url: 'x'})).toBeNull()
        expect(normalizeMenuItem({key: 'a', location: 'application'})).toBeNull()
        expect(normalizeMenuItem({key: 'a', location: 'nowhere', url: 'x'})).toBeNull()
    })

    it('不写位置的入口保留，只是不带 location', () => {
        const item = normalizeMenuItem({key: 'details', url: 'x', presentation: 'page'})
        expect(item).toMatchObject({key: 'details', url: 'x', presentation: 'page'})
        expect(item).not.toHaveProperty('location')
    })

    it('按 contract 补默认值，window 只在窗口打开时保留', () => {
        expect(normalizeMenuItem({key: 'a', location: 'application', url: 'x', window: {width: 500}})).toEqual({
            key: 'a',
            location: 'application',
            label: '',
            icon: '',
            url: 'x',
            presentation: 'page',
            chrome: 'default',
            popout: true,
            external: false,
            background: undefined,
            badge_clear_on_open: true,
        })
        expect(normalizeMenuItem({
            key: 'b',
            location: 'main/menu',
            url: 'x',
            presentation: 'window',
            window: {width: 500, mask_closable: true},
            chrome: 'immersive',
            popout: false,
            background: {light: 'white', dark: 'black'},
            capsule: {more_menus: [{label: '设置', value: 'setting'}, {label: '', value: 'x'}]},
        })).toMatchObject({
            presentation: 'window',
            window: {width: 500, height: 640, mask: false, mask_closable: false, draggable: true, resizable: true},
            chrome: 'immersive',
            popout: false,
            background: {light: 'white', dark: 'black'},
            capsule: {more_menus: [{label: '设置', value: 'setting'}]},
        })
    })

    it('胶囊位置按场景整理：只留有限数字，空场景去掉，数值不限', () => {
        expect(normalizeMenuItem({
            key: 'c',
            url: 'x',
            capsule: {position: {mobile: {top: 12.4, right: 'x'}, window: {}, page: {top: -20, right: 9999}, other: {top: 1}}},
        })?.capsule).toEqual({position: {mobile: {top: 12}, page: {top: -20, right: 9999}}})
        expect(normalizeMenuItem({key: 'd', url: 'x', capsule: {position: {mobile: {top: Number.NaN}}}})?.capsule).toBeUndefined()
    })
})

describe('buildMenus', () => {
    it('每个入口名称为 应用ID:key，同一应用 key 重复只留第一个，系统功能应用不展开，标题缺省用应用名，保留业务分类', () => {
        const menus = buildMenus([
            {id: 'okr', name: 'OKR', categories: ['project', '  '], menu_items: [{key: 'main', location: 'application', url: 'apps/okr/'}]},
            {id: 'ai', categories: ['ai'], menu_items: [
                {key: 'chat', location: 'application', label: '对话', url: 'apps/ai/chat'},
                {key: 'chat', location: 'main/menu', url: 'apps/ai/other'},
                {key: 'kb', location: 'main/menu', url: 'apps/ai/kb'},
            ]},
            {id: 'system-functions', menu_items: [{key: 'x', location: 'application', url: 'x'}]},
            {id: 'custom', custom: true, menu_items: [{key: 'menu1', location: 'application', url: 'https://c.com'}]},
            {id: 'empty'},
        ])
        expect(menus.map(menu => [menu.name, menu.label, menu.custom, menu.categories])).toEqual([
            ['okr:main', 'OKR', false, ['project']],
            ['ai:chat', '对话', false, ['ai']],
            ['ai:kb', 'ai', false, ['ai']],
            ['custom:menu1', 'custom', true, []],
        ])
    })
})
