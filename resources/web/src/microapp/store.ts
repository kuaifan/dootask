/**
 * 已安装的微应用与菜单
 * - 刷新（refresh）：先拉系统功能开关（不依赖应用商店），再拉应用商店的已安装列表；成功时追加管理员自定义菜单，
 *   管理员在最前面插入「应用商店」，展开菜单后初始化角标
 * - 刷新时机：登录后、重连后（基础数据）、进入应用中心、保存自定义菜单后、关闭应用商店后
 * - 应用 ID、版本和菜单持久化到 IndexedDB，启动时先用缓存显示入口；已安装列表只在内存里，用来对比出卸载 / 更新 / 重装
 * - AI 助手的入口（浮窗、AI 生成、AI 搜索等）另看成员在不在 AI 助手的工作范围内（employee/available），随刷新更新
 * - 版本门槛（contract 第 2 节）：主程序登记每个应用的最低版本（apps/min_versions），低于门槛的应用不打开
 */
import {defineStore} from 'pinia'
import {computed, ref} from 'vue'
import {get} from '@/api/client'
import {compareVersion} from '@/utils/version'
import {onBasicData} from '@/app/basic-data'
import {onCacheRead} from '@/app/cache'
import {$L, languageName} from '@/i18n'
import {apiUrl} from '@/platform/url'
import {refreshPluginSearchProviders} from '@/search/plugins'
import {idbGet, idbSet} from '@/storage/idb'
import {useFunctionsStore} from '@/system/functions'
import {useSystemStore} from '@/system/settings'
import {useUserStore} from '@/user/store'
import {useAppBadgeStore} from './badges'
import {buildMenus, diffApps, type InstalledApp, type MicroAppChange, type MicroAppLocation, type MicroAppMenu} from './menus'

declare module '@/storage/idb' {
    interface IdbSchema {
        microAppsIds: string[]
        microAppsMenus: MicroAppMenu[]
        /** 应用 ID → 已安装版本 */
        microAppsVersions: Record<string, string>
        /** 能不能用 AI 助手 */
        microAppsAssistant: boolean
        /** 应用 ID → 主程序要求的最低版本 */
        microAppsMinVersions: Record<string, string>
    }
}

/** AI 助手所在的应用 */
export const AI_APP_ID = 'ai'

type ChangeHandler = (changes: MicroAppChange[]) => void
const changeHandlers = new Set<ChangeHandler>()

/** 应用卸载 / 更新 / 重装时通知（微应用容器据此关闭并销毁相关应用） */
export function onMicroAppsChanged(handler: ChangeHandler): () => void {
    changeHandlers.add(handler)
    return () => changeHandlers.delete(handler)
}

/** 主程序自带的应用商店（只给管理员） */
export const APPSTORE_APP_ID = 'appstore'

/** 拼装应用商店入口地址；后端返回构建指纹时追加 _v 参数，强制穿透历史浏览器坏缓存 */
export function buildAppstoreUrl(build?: string): string {
    const base = 'appstore/internal?language={system_lang}&theme={system_theme}&hide_apps={store_hidden_app_ids}'
    const version = build?.trim()
    return version ? `${base}&_v=${encodeURIComponent(version)}` : base
}

function appstoreApp(build?: string): InstalledApp {
    return {
        id: APPSTORE_APP_ID,
        version: '1.0.0',
        menu_items: [{
            key: 'store',
            location: 'application/admin',
            label: $L('应用商店'),
            icon: apiUrl('../images/application/appstore.svg'),
            url: buildAppstoreUrl(build),
            chrome: 'immersive',
        }],
    }
}

/** 应用商店的已安装列表与前端构建指纹；商店不可用（返回码不是 200）时为 null */
async function fetchInstalled(token: string): Promise<{apps: InstalledApp[], build: string} | null> {
    const response = await fetch(apiUrl('../appstore/api/v1/internal/installed'), {
        cache: 'no-cache',
        headers: {Token: token, Language: languageName},
    })
    const body = await response.json() as {code?: number, data?: unknown}
    if (body.code !== 200) {
        return null
    }
    const build = response.headers.get('X-Appstore-Build')?.trim() ?? ''
    return {
        apps: Array.isArray(body.data) ? body.data as InstalledApp[] : [],
        build,
    }
}

/** 管理员自定义的菜单，没有图标的用默认图标；加载失败当作没有 */
/** 主程序登记的应用最低版本；取不到时为 null（沿用缓存） */
async function fetchMinVersions(): Promise<Record<string, string> | null> {
    try {
        const {data} = await get<Record<string, string>>('apps/min_versions')
        return data && typeof data === 'object' ? data : {}
    } catch (error) {
        console.warn('[microApps]', error)
        return null
    }
}

async function fetchCustomApps(): Promise<InstalledApp[]> {
    try {
        const {data} = await get<InstalledApp[]>('system/microapp_menu', {type: 'get'})
        const icon = apiUrl('../images/application/appstore-default.svg')
        return (Array.isArray(data) ? data : []).map(app => ({
            ...app,
            custom: true,
            menu_items: app.menu_items?.map(menu => ({...menu as Record<string, unknown>, icon: (menu as {icon?: string}).icon || icon})),
        }))
    } catch (error) {
        console.warn('[microApps]', error)
        return []
    }
}

export const useMicroAppStore = defineStore('microApps', () => {
    const installed = ref<InstalledApp[]>([])
    const ids = ref<string[]>([])
    const menus = ref<MicroAppMenu[]>([])
    const versions = ref<Record<string, string>>({})
    const minVersions = ref<Record<string, string>>({})

    /** AI 界面是否可见：装了 AI 应用；App 里还要系统设置已取到且没隐藏 AI */
    const aiVisible = computed(() => ids.value.includes(AI_APP_ID) && !useSystemStore().appAiHidden)
    const assistantUsable = ref(false)
    /** AI 助手的入口是否可见：AI 界面可见，且成员在 AI 助手的工作范围内 */
    const assistantVisible = computed(() => aiVisible.value && assistantUsable.value)

    function menusAt(location: MicroAppLocation): MicroAppMenu[] {
        return menus.value.filter(menu => menu.location === location && (menu.id !== AI_APP_ID || aiVisible.value))
    }

    /** 应用中心「常用」 */
    const applicationMenus = computed(() => menusAt('application'))
    /** 应用中心「管理员」 */
    const adminMenus = computed(() => menusAt('application/admin'))
    /** 桌面左侧主导航 */
    const mainMenus = computed(() => menusAt('main/menu'))

    async function restore(): Promise<void> {
        ids.value = await idbGet('microAppsIds') ?? []
        menus.value = await idbGet('microAppsMenus') ?? []
        versions.value = await idbGet('microAppsVersions') ?? {}
        minVersions.value = await idbGet('microAppsMinVersions') ?? {}
        assistantUsable.value = await idbGet('microAppsAssistant') ?? false
    }

    async function loadAssistant(): Promise<void> {
        let usable = false
        if (ids.value.includes(AI_APP_ID)) {
            const {data} = await get<{preset: string}[]>('employee/available')
            usable = data.some(employee => employee.preset === 'assistant')
        }
        assistantUsable.value = usable
        await idbSet('microAppsAssistant', usable)
    }

    /** 低于主程序门槛时返回要求的最低版本，否则为 null */
    function requiredVersion(id: string): string | null {
        const min = minVersions.value[id]
        if (!min) {
            return null
        }
        const version = versions.value[id] ?? ''
        return !version || compareVersion(version, min) < 0 ? min : null
    }

    async function apply(apps: InstalledApp[]): Promise<void> {
        const changes = diffApps(installed.value, apps)
        installed.value = apps
        const badges = useAppBadgeStore()
        changes.filter(change => change.type === 'uninstall').forEach(change => badges.clearApp(change.id))
        if (changes.length > 0) {
            changeHandlers.forEach(handler => handler(changes))
        }
        ids.value = apps.map(app => app.id)
        menus.value = buildMenus(apps)
        versions.value = Object.fromEntries(apps.filter(app => !app.custom && app.version).map(app => [app.id, app.version!]))
        await Promise.all([idbSet('microAppsIds', ids.value), idbSet('microAppsMenus', menus.value), idbSet('microAppsVersions', versions.value)])
    }

    async function load(): Promise<void> {
        const user = useUserStore()
        if (user.userId <= 0) {
            return
        }
        useFunctionsStore().load().catch(error => console.warn('[functions]', error))
        const installedResult = await fetchInstalled(user.token)
        if (!installedResult) {
            return
        }
        const [custom, min] = await Promise.all([fetchCustomApps(), fetchMinVersions()])
        if (min) {
            minVersions.value = min
            await idbSet('microAppsMinVersions', min)
        }
        await apply([...user.isAdmin ? [appstoreApp(installedResult.build)] : [], ...installedResult.apps, ...custom])
        await Promise.all([useAppBadgeStore().load(), loadAssistant(), refreshPluginSearchProviders()])
    }

    let loading: Promise<void> | null = null

    /** 刷新功能开关、已安装应用、菜单和角标；并发调用共用同一次，失败只记日志 */
    function refresh(): Promise<void> {
        loading ??= load().catch(error => console.warn('[microApps]', error)).finally(() => {
            loading = null
        })
        return loading
    }

    return {ids, menus, aiVisible, assistantVisible, applicationMenus, adminMenus, mainMenus, minVersions, restore, refresh, requiredVersion}
})

onCacheRead(() => useMicroAppStore().restore(), 'core')
onBasicData(() => useMicroAppStore().refresh())
