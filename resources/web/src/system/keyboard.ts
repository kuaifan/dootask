/**
 * 键盘设置：截图快捷键、发送方式，存 localStorage（与旧版同一个键）
 */
import {ref} from 'vue'

/** 发送方式：button 点按钮发送（回车换行），enter 回车发送 */
export type SendButtonMode = 'button' | 'enter'

export interface KeyboardSettings {
    /** 截图快捷键（Electron），小写，如 'shift+a'；空为不设置 */
    screenshot_key: string
    /** 移动端发送方式 */
    send_button_app: SendButtonMode
    /** 桌面端发送方式 */
    send_button_desktop: SendButtonMode
}

const STORAGE_KEY = '__system:keyboardConf__'

function sendMode(value: unknown, fallback: SendButtonMode): SendButtonMode {
    return value === 'button' || value === 'enter' ? value : fallback
}

export function normalizeKeyboard(value: Partial<Record<keyof KeyboardSettings, unknown>>): KeyboardSettings {
    return {
        screenshot_key: typeof value.screenshot_key === 'string' ? value.screenshot_key.trim().toLowerCase() : '',
        send_button_app: sendMode(value.send_button_app, 'button'),
        send_button_desktop: sendMode(value.send_button_desktop, 'enter'),
    }
}

function read(): KeyboardSettings {
    try {
        return normalizeKeyboard(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') ?? {})
    } catch {
        return normalizeKeyboard({})
    }
}

export const keyboardSettings = ref<KeyboardSettings>(read())

export function saveKeyboard(value: Partial<KeyboardSettings>): void {
    keyboardSettings.value = normalizeKeyboard({...keyboardSettings.value, ...value})
    localStorage.setItem(STORAGE_KEY, JSON.stringify(keyboardSettings.value))
}
