import {describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import {get} from '@/api/client'
import {deviceIcon, deviceName, deviceOs} from './device'
import DevicePage from './DevicePage.vue'
import {desktopMenu, isSettingAction, mobileMenuGroups, settingTitle, type SettingMenuContext} from './menu'

vi.mock('@/api/client', async original => ({
    ...await original<typeof import('@/api/client')>(),
    get: vi.fn(),
}))
vi.mock('@/i18n', () => ({$L: (text: string, ...args: unknown[]) => args.reduce<string>((s, arg) => s.replace('(*)', String(arg)), text)}))

const ctx: SettingMenuContext = {isAdmin: false, keyboard: false, appWindow: false, official: false, clientNewVersion: ''}
const paths = (items: {path: string}[]) => items.map(item => item.path)

describe('设置菜单', () => {
    it('普通用户网页端：无键盘、隐私、删除帐号与管理项', () => {
        expect(paths(desktopMenu(ctx))).toEqual([
            'personal', 'password', 'email', 'language', 'theme',
            'version', 'version-show', 'device', 'access-token', 'clearCache', 'logout',
        ])
    })

    it('管理员 + 官方服务器 + 键盘 / 应用窗口设置：全部显示，更新日志前不再重复加分隔线', () => {
        const menu = desktopMenu({...ctx, isAdmin: true, keyboard: true, appWindow: true, official: true})
        expect(paths(menu)).toEqual([
            'personal', 'password', 'email', 'language', 'theme', 'keyboard', 'app-window', 'privacy', 'delete',
            'system', 'license', 'system-update', 'version', 'version-show', 'device', 'access-token', 'clearCache', 'logout',
        ])
        expect(menu.find(item => item.path === 'version')?.divided).toBe(false)
        expect(desktopMenu(ctx).find(item => item.path === 'version')?.divided).toBe(true)
    })

    it('有客户端新版本时更新日志改名为更新客户端，标题不变', () => {
        const item = desktopMenu({...ctx, clientNewVersion: '1.2.3'}).find(item => item.path === 'version')!
        expect(item.name).toBe('更新客户端')
        expect(settingTitle([item], 'manage-setting-version')).toBe('更新日志')
    })

    it('移动端：没有个人设置与退出登录，空分组去掉', () => {
        const groups = mobileMenuGroups(ctx)
        expect(groups.map(paths)).toEqual([
            ['password', 'email', 'device', 'access-token'],
            ['language', 'theme'],
            ['version-show', 'version'],
            ['clearCache'],
        ])
        expect(groups.flat().every(item => item.icon)).toBe(true)
        expect(mobileMenuGroups({...ctx, isAdmin: true, official: true}).map(paths)).toContainEqual(['clearCache', 'delete'])
    })

    it('不在菜单里的子页标题为设置；动作判断', () => {
        expect(settingTitle(desktopMenu(ctx), 'manage-setting-checkin')).toBe('设置')
        expect(isSettingAction('logout')).toBe(true)
        expect(isSettingAction('device')).toBe(false)
    })
})

describe('登录设备', () => {
    it('图标', () => {
        expect(deviceIcon({app_type: 'iOS', app_name: 'iPad'})).toBe('tablet')
        expect(deviceIcon({app_type: 'iOS', app_name: 'iPhone'})).toBe('phone')
        expect(deviceIcon({app_type: 'iOS'})).toBe('apple')
        expect(deviceIcon({app_type: 'android', app_name: 'phablet'})).toBe('tablet')
        expect(deviceIcon({app_type: 'android'})).toBe('android')
        expect(deviceIcon({app_type: 'mac'})).toBe('macos')
        expect(deviceIcon({app_type: 'win'})).toBe('window')
        expect(deviceIcon({app_type: 'web'})).toBe('web')
        expect(deviceIcon({})).toBe('web')
    })

    it('名称与系统', () => {
        expect(deviceName({app_type: 'web', browser: 'Chrome'})).toBe('Chrome 浏览器')
        expect(deviceName({app_type: 'android', device_name: '小米', app_brand: 'Xiaomi'})).toBe('小米')
        expect(deviceName({app_type: 'android', app_brand: 'Xiaomi', app_model: '14'})).toBe('Xiaomi 14')
        expect(deviceName({app_type: 'mac', app_name: 'MacBook'})).toBe('MacBook 客户端')
        expect(deviceName({app_type: 'win'})).toBe('win 客户端')
        expect(deviceOs({app_os: 'iOS 18', os: 'x'})).toBe('iOS 18')
        expect(deviceOs({os: 'Windows'})).toBe('Windows')
        expect(deviceOs({})).toBe('')
    })

    it('DevicePage 桌面端系统信息使用英文半角括号且不含中文全角括号', async () => {
        vi.mocked(get).mockResolvedValueOnce({
            msg: 'ok',
            data: {
                list: [{
                    id: 1,
                    is_current: true,
                    created_at: '2026-12-30 10:00:00',
                    updated_at: '2026-12-30 10:05:00',
                    expired_at: '2027-01-30 10:00:00',
                    detail: {app_type: 'web', browser: 'Chrome', os: 'macOS'},
                }],
            },
        })

        const wrapper = mount(DevicePage, {
            global: {
                stubs: {
                    DooSpin: true,
                    DooButton: true,
                    DooPopover: {template: '<div><slot /></div>'},
                },
            },
        })
        await flushPromises()

        expect(wrapper.text()).toContain('(macOS)')
        expect(wrapper.text()).not.toContain('（')
        expect(wrapper.text()).not.toContain('）')
        wrapper.unmount()
    })
})
