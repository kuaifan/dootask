/**
 * 设置页菜单：桌面左侧列表与移动端分组列表
 * - 子页路由名为 manage-setting-{path}；privacy、version-show、clearCache、logout 是动作，不跳页
 * - 有客户端新版本时「更新日志」变成「更新客户端」，点击弹更新提示，不跳页
 */
import type {Component} from 'vue'
import {AppWindow, Contrast, FileText, Info, Key, KeyRound, Keyboard, Languages, Lock, Mail, RefreshCw, Settings, ShieldCheck, Smartphone, Trash, UserMinus} from 'lucide-vue-next'
import {$L} from '@/i18n'

export type SettingAction = 'privacy' | 'version-show' | 'clearCache' | 'logout'

export type SettingPath
    = | 'personal' | 'password' | 'email' | 'language' | 'theme' | 'keyboard' | 'app-window' | 'delete'
        | 'system' | 'license' | 'system-update' | 'version' | 'device' | 'access-token' | SettingAction

export interface SettingMenuItem {
    path: SettingPath
    name: string
    /** 子页标题（默认同 name） */
    title?: string
    /** 前面加分隔线（移动端为分组的第一项） */
    divided?: boolean
    icon?: Component
    /** 移动端图标底块的颜色，默认中性灰 */
    tone?: SettingTone
    danger?: boolean
}

export type SettingTone = 'primary' | 'info' | 'warning' | 'danger' | 'neutral'

export interface SettingMenuContext {
    isAdmin: boolean
    /** 键盘设置：Electron 或 App */
    keyboard: boolean
    /** 应用窗口设置：Electron */
    appWindow: boolean
    /** 隐私政策、删除帐号：官方服务器且在 App 里 */
    official: boolean
    /** 已下载好的客户端新版本 */
    clientNewVersion: string
}

export const SETTING_ACTIONS: readonly SettingAction[] = ['privacy', 'version-show', 'clearCache', 'logout']

export function isSettingAction(path: SettingPath): path is SettingAction {
    return SETTING_ACTIONS.includes(path as SettingAction)
}

function versionItem(ctx: SettingMenuContext): SettingMenuItem {
    return {path: 'version', name: ctx.clientNewVersion ? $L('更新客户端') : $L('更新日志'), title: $L('更新日志')}
}

export function desktopMenu(ctx: SettingMenuContext): SettingMenuItem[] {
    const menu: SettingMenuItem[] = [
        {path: 'personal', name: $L('个人设置')},
        {path: 'password', name: $L('密码设置')},
        {path: 'email', name: $L('修改邮箱')},
        {path: 'language', name: $L('语言设置'), divided: true},
        {path: 'theme', name: $L('主题设置')},
    ]
    if (ctx.keyboard) {
        menu.push({path: 'keyboard', name: $L('键盘设置')})
    }
    if (ctx.appWindow) {
        menu.push({path: 'app-window', name: $L('应用窗口')})
    }
    if (ctx.official) {
        menu.push({path: 'privacy', name: $L('隐私政策'), divided: true}, {path: 'delete', name: $L('删除帐号')})
    }
    if (ctx.isAdmin) {
        menu.push(
            {path: 'system', name: $L('系统设置'), divided: true},
            {path: 'license', name: 'License Key'},
            {path: 'system-update', name: $L('系统更新'), divided: true},
        )
    }
    menu.push(
        {...versionItem(ctx), divided: !ctx.isAdmin},
        {path: 'version-show', name: $L('版本')},
        {path: 'device', name: $L('登录设备'), divided: true},
        {path: 'access-token', name: $L('访问令牌')},
        {path: 'clearCache', name: $L('清除缓存')},
        {path: 'logout', name: $L('退出登录')},
    )
    return menu
}

/** 移动端：个人设置在顶部资料卡、退出登录在底部按钮，其余按语义分组 */
export function mobileMenuGroups(ctx: SettingMenuContext): SettingMenuItem[][] {
    const groups: (SettingMenuItem | false)[][] = [
        [
            {path: 'password', name: $L('密码设置'), icon: Lock, tone: 'info'},
            {path: 'email', name: $L('修改邮箱'), icon: Mail, tone: 'info'},
            {path: 'device', name: $L('登录设备'), icon: Smartphone, tone: 'info'},
            {path: 'access-token', name: $L('访问令牌'), icon: Key, tone: 'info'},
        ],
        [
            {path: 'language', name: $L('语言设置'), icon: Languages, tone: 'primary'},
            {path: 'theme', name: $L('主题设置'), icon: Contrast, tone: 'primary'},
            ctx.keyboard && {path: 'keyboard', name: $L('键盘设置'), icon: Keyboard, tone: 'primary'},
            ctx.appWindow && {path: 'app-window', name: $L('应用窗口'), icon: AppWindow, tone: 'primary'},
        ],
        [
            ctx.isAdmin && {path: 'system', name: $L('系统设置'), icon: Settings, tone: 'warning'},
            ctx.isAdmin && {path: 'license', name: 'License Key', icon: KeyRound, tone: 'warning'},
            ctx.isAdmin && {path: 'system-update', name: $L('系统更新'), icon: RefreshCw, tone: 'warning'},
        ],
        [
            {path: 'version-show', name: $L('版本'), icon: Info},
            {...versionItem(ctx), icon: FileText},
            ctx.official && {path: 'privacy', name: $L('隐私政策'), icon: ShieldCheck},
        ],
        [
            {path: 'clearCache', name: $L('清除缓存'), icon: Trash},
            ctx.official && {path: 'delete', name: $L('删除帐号'), icon: UserMinus, tone: 'danger', danger: true},
        ],
    ]
    return groups
        .map(group => group.filter((item): item is SettingMenuItem => !!item))
        .filter(group => group.length > 0)
}

/** 当前子页的标题，不在菜单里（如签到子页）时为「设置」 */
export function settingTitle(menu: SettingMenuItem[], routeName: unknown): string {
    const item = menu.find(item => routeName === `manage-setting-${item.path}`)
    return item ? item.title ?? item.name : $L('设置')
}
