import {describe, expect, it, vi} from 'vitest'
import type {MicroAppMenu} from '@/microapp/menus'
import {applySavedOrder, collectCards, mergeCards, normalizeSorts, sortChanged, sortPayload, systemCards, type AppCard} from './cards'
import {createCustomMenu, duplicateCustomMenu, formatCustomMenu, normalizeCustomMenus} from './custom-menus'
import {parseScan} from './scan'

vi.mock('@/i18n', () => ({$L: (text: string) => text}))

const menu = (name: string) => ({id: name, name, label: name, url: `https://a.com/${name}`, location: 'application'}) as MicroAppMenu
const keys = (cards: AppCard[]) => cards.map(card => card.key)

describe('系统卡片', () => {
    const ctx = {enabled: () => true, isAdmin: false, portrait: false, app: false}

    it('横屏不显示日历、文件、设置，非 App 不显示扫一扫，非管理员没有管理卡片', () => {
        const values = systemCards(ctx).map(card => card.value)
        expect(values).not.toContain('calendar')
        expect(values).not.toContain('setting')
        expect(values).not.toContain('scan')
        expect(values).not.toContain('ldap')
        expect(values).toContain('mybot')
    })

    it('竖屏 App 管理员全部显示；功能关闭的隐藏', () => {
        const values = systemCards({...ctx, isAdmin: true, portrait: true, app: true, enabled: name => name !== 'report'}).map(card => card.value)
        expect(values).toEqual(expect.arrayContaining(['calendar', 'file', 'setting', 'scan', 'allUser']))
        expect(values).not.toContain('report')
    })
})

describe('卡片排序', () => {
    const systems = systemCards({enabled: () => true, isAdmin: true, portrait: false, app: false})
    const base = collectCards([menu('okr')], systems, 'base')
    const admin = collectCards([], systems, 'admin')

    it('微应用在前，系统卡片按默认排序值，按组分开', () => {
        expect(base[0]!.key).toBe('micro:okr')
        expect(keys(base).slice(1, 4)).toEqual(['system:favorite', 'system:recent', 'system:report'])
        expect(keys(admin)).toEqual(['system:ldap', 'system:mail', 'system:appPush', 'system:complaint', 'system:exportManage', 'system:allUser'])
    })

    it('已保存的顺序优先，没保存的接在后面', () => {
        const ordered = applySavedOrder(base, ['system:report', 'micro:okr', 'system:gone'])
        expect(keys(ordered).slice(0, 3)).toEqual(['system:report', 'micro:okr', 'system:favorite'])
        expect(ordered).toHaveLength(base.length)
    })

    it('排序中来源变化：保留顺序、去掉没了的、新的接在后面', () => {
        const current = applySavedOrder(base, ['system:report'])
        const source = collectCards([menu('crm')], systems, 'base')
        const merged = mergeCards(current, source)
        expect(merged[0]!.key).toBe('system:report')
        expect(keys(merged)).not.toContain('micro:okr')
        expect(merged.at(-1)!.key).toBe('micro:crm')
    })

    it('提交时和默认一样的组为空数组；变化检测', () => {
        const moved = applySavedOrder(base, ['system:report'])
        expect(sortPayload({base: moved, admin}, {base, admin})).toEqual({base: keys(moved), admin: []})
        const initial = {base: keys(base), admin: keys(admin)}
        expect(sortChanged({base, admin}, initial)).toBe(false)
        expect(sortChanged({base: moved, admin}, initial)).toBe(true)
    })

    it('接口排序只留非空字符串', () => {
        expect(normalizeSorts({base: [' a ', '', 1, 'b'], admin: null})).toEqual({base: ['a', 'b'], admin: []})
        expect(normalizeSorts(null)).toEqual({base: [], admin: []})
    })
})

describe('自定义应用菜单', () => {
    it('读取：取第一个菜单，可见范围数组转 admin / all，背景色拆成浅色 / 深色，表单没有的字段保留', () => {
        const [draft] = normalizeCustomMenus([{id: 'okr', name: 'OKR', version: '1', visible_to: ['all'], menu_items: [{
            key: 'k1',
            label: 'OKR',
            url: 'https://a.com',
            location: 'main/menu',
            presentation: 'window',
            window: {width: 500, mask: true},
            chrome: 'immersive',
            background: {light: 'white', dark: 'black'},
            badge_clear_on_open: false,
        }]}])
        expect(draft!.menu).toMatchObject({label: 'OKR', location: 'main/menu', visible_to: 'all', presentation: 'window', window: {width: 500, height: 640, mask: true, mask_closable: false, draggable: true, resizable: true}, chrome: 'immersive', popout: true, background_light: 'white', background_dark: 'black'})
        expect(formatCustomMenu(draft!)).toEqual({
            id: 'okr',
            name: 'OKR',
            version: '1',
            visible_to: 'all',
            menu_items: [expect.objectContaining({key: 'k1', badge_clear_on_open: false, label: 'OKR', url: 'https://a.com', presentation: 'window', window: {width: 500, height: 640, mask: true, mask_closable: false, draggable: true, resizable: true}, chrome: 'immersive', background: {light: 'white', dark: 'black'}})],
        })
        const item = formatCustomMenu(draft!)!.menu_items[0]!
        expect(item).not.toHaveProperty('visible_to')
    })

    it('不是窗口时不提交窗口参数，背景色没填不提交', () => {
        const draft = {...createCustomMenu(), id: 'a'}
        draft.menu.url = 'https://a.com'
        draft.menu.window.width = 500
        const item = formatCustomMenu(draft)!.menu_items[0]!
        expect(item).not.toHaveProperty('window')
        expect(item).not.toHaveProperty('background')
    })

    it('必填缺失返回 null；标题可退回应用名称', () => {
        const draft = createCustomMenu()
        expect(formatCustomMenu(draft)).toBeNull()
        draft.id = 'x'
        draft.name = 'X'
        draft.menu.url = ' https://x.com '
        expect(formatCustomMenu(draft)!.menu_items[0]).toMatchObject({label: 'X', url: 'https://x.com'})
    })

    it('复制加后缀、换 uid', () => {
        const draft = {...createCustomMenu(), id: 'a', name: 'A'}
        draft.menu.label = 'L'
        const copy = duplicateCustomMenu(draft)
        expect(copy).toMatchObject({id: 'a_copy', name: 'A copy', menu: {label: 'L copy'}})
        expect(copy.uid).not.toBe(draft.uid)
    })
})

describe('扫一扫', () => {
    it('本服务器登录码、其他服务器登录码、网址、文本', () => {
        expect(parseScan('https://Demo.com/login?qrcode=abc', 'demo.com')).toEqual({kind: 'login', code: 'abc'})
        expect(parseScan('https://other.com/login?qrcode=abc', 'demo.com')).toEqual({kind: 'login-mismatch', host: 'other.com', current: 'demo.com'})
        expect(parseScan('http://x.com/a', 'demo.com')).toEqual({kind: 'url', url: 'http://x.com/a'})
        expect(parseScan('hello', 'demo.com')).toEqual({kind: 'text', text: 'hello'})
    })
})
