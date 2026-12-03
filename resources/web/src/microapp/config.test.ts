import {describe, expect, it} from 'vitest'
import {
    appendQuery,
    backgroundColor,
    buildConfig,
    microAppLinkConfig,
    okrDetailsApp,
    pushCachedApp,
    replaceVariables,
    resolveMicroAppId,
    resolveUrl,
    type BuildContext,
    type MicroAppConfig,
} from './config'
import {buildMenus} from './menus'

const SERVER = 'https://demo.example.com:8443/'

const context: BuildContext = {
    ids: ['okr', 'dootask-ai', 'custom'],
    menus: buildMenus([
        {id: 'okr', name: 'OKR', menu_items: [
            {key: 'main', location: 'application', url: 'apps/okr/', background: {light: 'white', dark: 'black'}},
            {key: 'details', location: 'application', url: 'apps/okr/#/details', presentation: 'window', window: {width: 600, mask: true}, popout: false, capsule: {more_menus: [{label: '设置', value: 'setting'}]}},
            {key: 'review', url: 'apps/okr/#/review'},
        ]},
        {id: 'dootask-ai', menu_items: [{key: 'chat', location: 'main/menu', url: '/apps/ai/{system_lang}?theme={system_theme}', chrome: 'immersive'}]},
        {id: 'custom', custom: true, origins: ['https://c.example.com', 'https://login.example.com/x', 'bad'], menu_items: [{key: 'menu1', location: 'application', url: 'https://c.example.com/', external: true}]},
    ]),
    serverUrl: SERVER,
    variables: {theme: 'dark', language: 'zh', storeHiddenAppIds: ['ai', 'x']},
}

describe('resolveMicroAppId', () => {
    it('完全相同或按后缀匹配，未安装为 null', () => {
        expect(resolveMicroAppId(context.ids, 'okr')).toBe('okr')
        expect(resolveMicroAppId(context.ids, 'ai')).toBe('dootask-ai')
        expect(resolveMicroAppId(context.ids, 'none')).toBeNull()
        expect(resolveMicroAppId(context.ids, '')).toBeNull()
    })
})

describe('resolveUrl', () => {
    it('相对地址拼服务器地址，:端口换成服务器主机，替换 {system_base_url}', () => {
        expect(resolveUrl('/apps/okr/', SERVER)).toBe('https://demo.example.com:8443/apps/okr/')
        expect(resolveUrl(':3000/x', SERVER)).toBe('https://demo.example.com:3000/x')
        expect(resolveUrl('{system_base_url}/z', SERVER)).toBe('https://demo.example.com:8443/z')
        expect(resolveUrl('https://other.com/a', SERVER)).toBe('https://other.com/a')
    })
})

describe('replaceVariables', () => {
    it('替换主题、语言、应用商店隐藏的应用（编码）', () => {
        expect(replaceVariables('?th={system_theme}&l={system_lang}&h={store_hidden_app_ids}', context.variables)).toBe('?th=dark&l=zh&h=ai%2Cx')
    })
})

describe('appendQuery', () => {
    it('拼在 # 之前，没有 query 时原样', () => {
        expect(appendQuery('https://a.com/x?a=1#/y', {id: 3, b: true})).toBe('https://a.com/x?a=1&id=3&b=true#/y')
        expect(appendQuery('https://a.com/x', undefined)).toBe('https://a.com/x')
    })
})

describe('buildConfig', () => {
    it('没有应用 ID 为 invalid，未安装带回 ID，入口不存在带回 key', () => {
        expect(buildConfig({key: 'main'}, context)).toEqual({error: 'invalid'})
        expect(buildConfig({id: 'none'}, context)).toEqual({error: 'not_installed', id: 'none'})
        expect(buildConfig({id: 'okr', key: 'none'}, context)).toEqual({error: 'no_entry', id: 'okr', key: 'none'})
    })

    it('按 key 找入口，query 拼到地址上', () => {
        const result = buildConfig({id: 'okr', key: 'details', query: {id: 3, bad: {}}}, context)
        expect(result).toEqual({
            config: {
                id: 'okr',
                key: 'details',
                name: 'okr:details',
                title: 'OKR',
                url: 'https://demo.example.com:8443/apps/okr/?id=3#/details',
                query: {id: 3},
                origin: 'https://demo.example.com:8443',
                origins: ['https://demo.example.com:8443'],
                presentation: 'window',
                window: {width: 600, height: 640, mask: true, mask_closable: false, draggable: true, resizable: true},
                chrome: 'default',
                popout: false,
                external: false,
                background: undefined,
                capsuleMenus: [{label: '设置', value: 'setting'}],
                capsulePosition: {},
                badge_clear_on_open: true,
                transient: false,
                sdk: true,
            },
        })
    })

    it('不写 location 的入口是临时页面', () => {
        const review = buildConfig({id: 'okr', key: 'review'}, context)
        expect('config' in review && review.config.transient).toBe(true)
    })

    it('不传 key 取第一个入口；短 ID 解析；路径里的变量也能替换', () => {
        const okr = buildConfig({id: 'okr'}, context)
        expect('config' in okr && okr.config).toMatchObject({key: 'main', background: {light: 'white', dark: 'black'}})
        const ai = buildConfig({id: 'ai'}, context)
        expect('config' in ai && ai.config).toMatchObject({id: 'dootask-ai', name: 'dootask-ai:chat', chrome: 'immersive', url: 'https://demo.example.com:8443/apps/ai/zh?theme=dark'})
    })

    it('管理员自定义菜单不走 SDK；允许的 origin 合并入口地址和应用登记的', () => {
        const result = buildConfig({id: 'custom'}, context)
        expect('config' in result && result.config).toMatchObject({sdk: false, external: true, origin: 'https://c.example.com', origins: ['https://c.example.com', 'https://login.example.com']})
    })
})

describe('backgroundColor', () => {
    it('一个颜色原样；{light, dark} 按主题取，深色缺失用浅色；没配置为 transparent', () => {
        expect(backgroundColor('red', true)).toBe('red')
        expect(backgroundColor({light: 'white', dark: 'black'}, true)).toBe('black')
        expect(backgroundColor({light: 'white', dark: 'black'}, false)).toBe('white')
        expect(backgroundColor({light: 'white'}, true)).toBe('white')
        expect(backgroundColor(undefined, true)).toBe('transparent')
    })
})

describe('pushCachedApp', () => {
    it('同名覆盖到最后，超过 50 条删最早的 10 条', () => {
        const app = (name: string) => ({name}) as MicroAppConfig
        expect(pushCachedApp([app('a'), app('b')], app('a')).map(item => item.name)).toEqual(['b', 'a'])
        const list = Array.from({length: 51}, (_, index) => app(String(index)))
        const next = pushCachedApp(list, app('new'))
        expect(next).toHaveLength(42)
        expect(next[0]!.name).toBe('10')
        expect(next.at(-1)!.name).toBe('new')
    })
})

describe('microAppLinkConfig', () => {
    it('data-app-id、data-app-key、data-app-query（JSON 对象）', () => {
        const el = document.createElement('div')
        el.dataset.appId = 'approve'
        el.dataset.appKey = 'details'
        el.dataset.appQuery = JSON.stringify({id: 5})
        expect(microAppLinkConfig(el.dataset)).toEqual({id: 'approve', key: 'details', query: {id: 5}})
    })

    it('没有应用 ID 为 null，query 不是 JSON 时忽略', () => {
        const el = document.createElement('div')
        expect(microAppLinkConfig(el.dataset)).toBeNull()
        el.dataset.appId = 'approve'
        el.dataset.appQuery = '{bad'
        expect(microAppLinkConfig(el.dataset)).toEqual({id: 'approve'})
    })
})

describe('okrDetailsApp', () => {
    it('打开 OKR 的 details 入口', () => {
        expect(okrDetailsApp(9)).toEqual({id: 'okr', key: 'details', query: {id: 9}})
    })
})
