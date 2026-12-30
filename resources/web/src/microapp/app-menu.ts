/**
 * 应用的操作菜单（胶囊「···」、侧栏「已打开的应用」右键共用）：打开方式、新窗口 / 移回、重新加载、关闭应用
 * - 胶囊在前面另加应用自己登记的菜单（menu:value），由胶囊处理
 * - 窄屏胶囊的底部面板排成宫格（appMenuTiles）：回首页、重新加载当前页、应用的菜单、新窗口 / 移回、关闭应用
 */
import {ArrowDownToLine, House, Power, RotateCw, SquareArrowOutUpRight, Star, Zap} from 'lucide-vue-next'
import {microCardKey} from '@/application/cards'
import {useAppSortStore} from '@/application/sorts'
import {$L} from '@/i18n'
import {isElectron, modKey} from '@/platform/env'
import type {DropdownOption} from '@/ui/dropdown'
import {toast} from '@/ui/toast'
import {
    canPopout,
    changePresentation,
    dockBack,
    isMobileWeb,
    microAppState,
    placementOf,
    popoutMicroApp,
    reloadMicroApp,
    requestClose,
    restartMicroApp,
    type MicroAppInstance,
} from './host'
import type {MicroAppPresentation} from './menus'
import {useMicroAppStore} from './store'

/** 仅允许在应用中心「常用」区出现的微应用入口支持收藏，避免管理员或临时隐藏页出现无效收藏项 */
function favoriteKeyOf(app: MicroAppInstance): string | null {
    const menu = useMicroAppStore().applicationMenus.find(item => item.name === app.name)
    return menu ? microCardKey(menu) : null
}

function favoriteMenuItem(app: MicroAppInstance, withIcon = false): DropdownOption[] {
    const key = favoriteKeyOf(app)
    if (!key) {
        return []
    }
    const favorited = useAppSortStore().isFavorite(key)
    return [{label: favorited ? $L('取消收藏') : $L('收藏'), command: 'favorite', ...withIcon ? {icon: Star} : {}}]
}

/** 打开方式：只有桌面端（移动端一律整页） */
function presentationItems(app: MicroAppInstance): DropdownOption[] {
    if (placementOf(app) === 'full' || isMobileWeb()) {
        return []
    }
    const labels: Record<MicroAppPresentation, string> = {page: $L('整页打开'), window: $L('窗口打开')}
    return (Object.keys(labels) as MicroAppPresentation[]).map(value => ({label: labels[value], command: `presentation:${value}`, checked: app.presentation === value}))
}

function windowItems(app: MicroAppInstance): DropdownOption[] {
    if (placementOf(app) === 'full') {
        if (microAppState.windowType !== 'popout') {
            return []
        }
        return [{label: isElectron ? $L('移回主窗口') : $L('回到 DooTask 中打开'), command: 'dock'}]
    }
    if (!canPopout(app)) {
        return []
    }
    return [{label: isElectron ? $L('新窗口打开') : $L('新标签页打开'), command: 'popout', hint: $L('(*) + 点击', modKey)}]
}

/** 菜单分组（调用方用 joinMenuGroups 拼起来）：打开方式、收藏和新窗口 / 移回同一组，不加分隔线 */
export function appMenuGroups(app: MicroAppInstance): DropdownOption[][] {
    return [
        [...presentationItems(app), ...windowItems(app), ...favoriteMenuItem(app)],
        [
            {label: $L('重新加载'), command: 'restart'},
            {label: $L('关闭应用'), command: 'destroy', danger: true},
        ],
    ]
}

/** 窄屏胶囊的宫格项（custom 是应用自己的菜单，统一用一个通用图标） */
export function appMenuTiles(app: MicroAppInstance, custom: DropdownOption[]): DropdownOption[] {
    const windowTiles = windowItems(app).map(item => ({...item, hint: undefined, icon: item.command === 'dock' ? ArrowDownToLine : SquareArrowOutUpRight}))
    return [
        {label: $L('回首页'), command: 'restart', icon: House},
        {label: $L('重新加载'), command: 'reload', icon: RotateCw},
        ...favoriteMenuItem(app, true),
        ...custom.map(item => ({...item, icon: Zap})),
        ...windowTiles,
        {label: $L('关闭应用'), command: 'destroy', icon: Power, danger: true},
    ]
}

/** 执行选中的项；不是这里的命令返回 false */
export function runAppMenu(app: MicroAppInstance, item: DropdownOption): boolean {
    const command = String(item.command)
    if (command === 'popout') {
        void popoutMicroApp(app.name)
    } else if (command === 'dock') {
        void dockBack()
    } else if (command === 'favorite') {
        const key = favoriteKeyOf(app)
        if (key) {
            void useAppSortStore().toggleFavorite(key).then(favorited => {
                if (favorited !== null) {
                    toast.success(favorited ? $L('已收藏到应用中心') : $L('已取消收藏'))
                }
            })
        }
    } else if (command === 'restart') {
        restartMicroApp(app.name)
    } else if (command === 'reload') {
        reloadMicroApp(app.name)
    } else if (command === 'destroy') {
        void requestClose(app.name)
    } else if (command.startsWith('presentation:')) {
        if (!item.checked) {
            void changePresentation(app.name, command.slice(13) as MicroAppPresentation)
        }
    } else {
        return false
    }
    return true
}
