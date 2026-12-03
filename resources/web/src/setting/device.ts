/**
 * 登录设备（users/device/list）的图标、名称、系统
 */
import {$L} from '@/i18n'

export interface DeviceDetail {
    app_type?: string
    app_name?: string
    app_brand?: string
    app_model?: string
    app_os?: string
    device_name?: string
    browser?: string
    os?: string
}

export interface LoginDevice {
    id: number
    detail: DeviceDetail
    is_current?: boolean
    created_at: string
    updated_at: string
    expired_at: string
}

/** 对应 public/images/device/ 下的图标文件名 */
export type DeviceIcon = 'tablet' | 'phone' | 'apple' | 'android' | 'macos' | 'window' | 'web'

export function deviceIcon({app_type = '', app_name = ''}: DeviceDetail): DeviceIcon {
    if (/ios/i.test(app_type)) {
        if (/ipad/i.test(app_name)) {
            return 'tablet'
        }
        return /iphone/i.test(app_name) ? 'phone' : 'apple'
    }
    if (/android/i.test(app_type)) {
        return /(tablet|phablet)/i.test(app_name) ? 'tablet' : 'android'
    }
    if (/mac/i.test(app_type)) {
        return 'macos'
    }
    if (/win/i.test(app_type)) {
        return 'window'
    }
    return 'web'
}

/** 网页端为「xx 浏览器」，其他依次取设备名、品牌 + 型号、「xx 客户端」 */
export function deviceName({app_type = '', app_name, app_brand, app_model, device_name, browser}: DeviceDetail): string {
    if (/web/i.test(app_type)) {
        return $L('(*) 浏览器', browser ?? '')
    }
    if (device_name) {
        return device_name
    }
    if (app_brand) {
        return [app_brand, app_model].filter(Boolean).join(' ')
    }
    return $L('(*) 客户端', app_name || app_type)
}

export function deviceOs({app_os, os}: DeviceDetail): string {
    return app_os || os || ''
}
