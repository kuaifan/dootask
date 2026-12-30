import {describe, expect, it, vi} from 'vitest'
import type {MicroAppMenu} from '@/microapp/menus'
import {
    applySavedOrder,
    buildCategoryFilters,
    cardCategories,
    collectCards,
    collectFavoriteCards,
    filterCardsByCategory,
    mergeCards,
    normalizeCategorySlug,
    normalizeSorts,
    sortChanged,
    sortPayload,
    systemCards,
    toggleFavoriteKey,
    type AppCard,
} from './cards'
import {createCustomMenu, duplicateCustomMenu, formatCustomMenu, normalizeCustomMenus} from './custom-menus'
import {parseScan} from './scan'
import {collectGlobalAppCards, filterAppCards, scoreAppCard, shortAppId} from './search'

vi.mock('@/i18n', () => ({$L: (text: string) => text}))

const menu = (name: string, categories: string[] = []) => ({id: name, name, label: name, url: `https://a.com/${name}`, location: 'application', categories}) as MicroAppMenu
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
        expect(sortPayload({base: moved, admin}, {base, admin}, ['micro:okr'])).toEqual({favorites: ['micro:okr'], base: keys(moved), admin: []})
        const initial = {favorites: ['micro:okr'], base: keys(base), admin: keys(admin)}
        expect(sortChanged({base, admin}, initial)).toBe(false)
        expect(sortChanged({base: moved, admin}, initial)).toBe(true)
        expect(sortChanged({base, admin}, initial, ['system:report', 'micro:okr'])).toBe(true)
    })

    it('接口排序只留非空字符串且保留 favorites', () => {
        expect(normalizeSorts({favorites: [' micro:okr ', '', 'micro:okr'], base: [' a ', '', 1, 'b'], admin: null})).toEqual({
            favorites: ['micro:okr'],
            base: ['a', 'b'],
            admin: [],
        })
        expect(normalizeSorts(null)).toEqual({favorites: [], base: [], admin: []})
    })
})

describe('收藏与业务分类筛选', () => {
    const systems = systemCards({enabled: () => true, isAdmin: false, portrait: false, app: false})
    const cards = collectCards([
        menu('wiki', ['knowledge']),
        menu('crm', ['customer', 'sales']),
        menu('bom', ['manufacturing']),
        menu('custom-link', []),
    ], systems, 'base')

    it('收藏切换：新增置顶、再次点击移出；收集时自动跳过不存在的 key', () => {
        const added = toggleFavoriteKey(['system:report'], 'micro:wiki')
        expect(added).toEqual({next: ['micro:wiki', 'system:report'], favorited: true})
        const removed = toggleFavoriteKey(added.next, 'micro:wiki')
        expect(removed).toEqual({next: ['system:report'], favorited: false})
        expect(keys(collectFavoriteCards(cards, ['micro:crm', 'micro:gone', 'system:report']))).toEqual(['micro:crm', 'system:report'])
    })

    it('分类规整与统计：系统卡片归系统功能，旧/社区 slug 平滑映射，空分类归其他', () => {
        expect(normalizeCategorySlug('knowledge')).toBe('document')
        expect(normalizeCategorySlug('manufacturing')).toBe('admin')
        expect(normalizeCategorySlug('unknown_xyz')).toBeNull()
        expect(cardCategories(cards[0]!)).toEqual(['document'])
        expect(cardCategories(cards[1]!)).toEqual(['customer'])
        expect(cardCategories(cards[2]!)).toEqual(['admin'])
        expect(cardCategories(cards[3]!)).toEqual(['other'])
        expect(cardCategories(cards.find(c => c.key === 'system:report')!)).toEqual(['system'])

        const filters = buildCategoryFilters(cards)
        expect(filters.map(item => item.key)).toEqual(['system', 'admin', 'customer', 'document', 'other'])
        expect(keys(filterCardsByCategory(cards, 'document'))).toEqual(['micro:wiki'])
        expect(keys(filterCardsByCategory(cards, 'other'))).toEqual(['micro:custom-link'])
        expect(filterCardsByCategory(cards, 'all')).toHaveLength(cards.length)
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

describe('应用搜索', () => {
    const micro = (id: string, label: string, location?: MicroAppMenu['location']): MicroAppMenu => ({
        id,
        key: 'home',
        name: `${id}:home`,
        label,
        icon: '',
        url: `apps/${id}/`,
        location,
        presentation: 'page',
        chrome: 'immersive',
        popout: true,
        external: false,
        badge_clear_on_open: true,
        custom: false,
        origins: [],
        categories: [],
    })

    it('提取社区应用短 ID，官方应用保持原样', () => {
        expect(shortAppId('community_kuaifan_bi-insights')).toBe('bi-insights')
        expect(shortAppId('community_kuaifan_payslip')).toBe('payslip')
        expect(shortAppId('meeting-room')).toBe('meeting-room')
    })

    it('按名称、短 ID、分词片段和多词匹配，且按相关度稳定排序', () => {
        const cards: AppCard[] = [
            {key: 'micro:1', kind: 'micro', menu: micro('community_kuaifan_bi-insights', '效能 BI', 'application')},
            {key: 'micro:2', kind: 'micro', menu: micro('community_kuaifan_payslip', '工资条', 'application')},
            {key: 'micro:3', kind: 'micro', menu: micro('community_kuaifan_crm', '客户关系管理', 'application')},
            {key: 'system:report', kind: 'system', system: {value: 'report', label: '工作报告', icon: 'report', sort: 50}},
        ]

        expect(filterAppCards(cards, '')).toHaveLength(4)
        expect(keys(filterAppCards(cards, 'payslip'))).toEqual(['micro:2'])
        expect(keys(filterAppCards(cards, 'CRM'))).toEqual(['micro:3'])
        expect(keys(filterAppCards(cards, 'insights'))).toEqual(['micro:1'])
        expect(keys(filterAppCards(cards, '客户 管理'))).toEqual(['micro:3'])
        expect(keys(filterAppCards(cards, '工'))).toEqual(['micro:2', 'system:report'])
        expect(scoreAppCard(cards[1]!, '工资条')).toBeGreaterThan(scoreAppCard(cards[1]!, 'payslip'))
        expect(scoreAppCard(cards[1]!, 'payslip')).toBeGreaterThan(scoreAppCard(cards[1]!, '工资'))
        expect(scoreAppCard(cards[1]!, '工资')).toBeGreaterThan(scoreAppCard(cards[1]!, 'pay'))
        expect(scoreAppCard(cards[1]!, 'pay')).toBeGreaterThan(scoreAppCard(cards[1]!, 'slip'))
    })

    it('支持中文拼音全拼、首字母与中英混排搜索', () => {
        const cards: AppCard[] = [
            {key: 'micro:1', kind: 'micro', menu: micro('community_kuaifan_bi-insights', '效能 BI', 'application')},
            {key: 'micro:2', kind: 'micro', menu: micro('community_kuaifan_payslip', '工资条', 'application')},
            {key: 'micro:3', kind: 'micro', menu: micro('community_kuaifan_crm', '客户关系管理', 'application')},
            {key: 'micro:4', kind: 'micro', menu: micro('community_kuaifan_travel', '差旅报销', 'application')},
            {key: 'system:report', kind: 'system', system: {value: 'report', label: '工作报告', icon: 'report', sort: 50}},
        ]

        // 完整全拼与完整首字母
        expect(keys(filterAppCards(cards, 'gongzitiao'))).toEqual(['micro:2'])
        expect(keys(filterAppCards(cards, 'gzt'))).toEqual(['micro:2'])
        expect(keys(filterAppCards(cards, 'GZT'))).toEqual(['micro:2'])
        expect(keys(filterAppCards(cards, 'gzbg'))).toEqual(['system:report'])
        // 前缀与多词拼音
        expect(keys(filterAppCards(cards, 'gz'))).toEqual(['micro:2', 'system:report'])
        expect(keys(filterAppCards(cards, 'kh gl'))).toEqual(['micro:3'])
        // 中英混排（「效能 BI」→ xiaonengbi / xnbi / xn）
        expect(keys(filterAppCards(cards, 'xn'))).toEqual(['micro:1'])
        expect(keys(filterAppCards(cards, 'xnbi'))).toEqual(['micro:1'])
        // ü 转 v（差旅报销 → chalvbaoxiao）
        expect(keys(filterAppCards(cards, 'chalv'))).toEqual(['micro:4'])
        // 权重：精确全拼/首字母 > 全拼前缀 > 子串
        expect(scoreAppCard(cards[1]!, 'gzt')).toBeGreaterThan(scoreAppCard(cards[1]!, 'gz'))
        expect(scoreAppCard(cards[1]!, 'gz')).toBeGreaterThan(scoreAppCard(cards[1]!, 'zitiao'))
    })

    it('全局搜索收集有菜单位置的微应用（去重）和可全局直达的系统功能', () => {
        const systems = systemCards({enabled: () => true, isAdmin: true, portrait: true, app: true})
        const menus = [
            micro('community_kuaifan_crm', '客户关系管理', 'application'),
            micro('community_kuaifan_crm', '客户关系管理', 'application'),
            micro('okr', 'OKR 详情'),
            micro('appstore', '应用商店', 'application/admin'),
        ]
        const list = collectGlobalAppCards(menus, systems)
        const resultKeys = keys(list)
        expect(resultKeys).toContain('micro:community_kuaifan_crm:home')
        expect(resultKeys).toContain('micro:appstore:home')
        expect(resultKeys).not.toContain('micro:okr:home')
        expect(resultKeys).toContain('system:report')
        expect(resultKeys).toContain('system:allUser')
        expect(resultKeys).not.toContain('system:vote')
        expect(resultKeys).not.toContain('system:ldap')
        expect(resultKeys).not.toContain('system:scan')
    })
})
