/* eslint-disable local/no-hardcoded-color -- 背景色预设是业务数据（存在任务、会话上），与主题无关 */
/**
 * 任务 / 会话的背景色预设（同旧版 taskColorList）
 * 存的是浅色实底，深色主题下改成用主色调混进表面色，否则太亮、配浅色文字看不清
 */
import {themeName} from '@/system/theme'

export interface TaskColor {
    /** 名称（显示时翻译） */
    name: string
    /** 存储的背景色，空为默认 */
    color: string
    /** 主色调：菜单色块、深色主题下的底色 */
    primary: string
}

export const TASK_COLORS: readonly TaskColor[] = [
    {name: '默认', color: '', primary: ''},
    {name: '黄色', color: '#fffae6', primary: '#f2d86d'},
    {name: '蓝色', color: '#e5f5ff', primary: '#51abea'},
    {name: '绿色', color: '#ecffe5', primary: '#73b45c'},
    {name: '粉色', color: '#ffeaee', primary: '#ff819c'},
    {name: '紫色', color: '#f6ecff', primary: '#b583e3'},
    {name: '灰色', color: '#f3f3f3', primary: '#999999'},
]

/** 菜单里「默认」项的色块 */
export const DEFAULT_SWATCH = '#dddddd'

/** 按当前主题显示的背景色，空为不设 */
export function taskBgColor(color: string | null | undefined): string {
    if (!color || themeName.value !== 'dark') {
        return color ?? ''
    }
    const lower = color.toLowerCase()
    const primary = TASK_COLORS.find(item => item.color === lower)?.primary || color
    return `color-mix(in srgb, ${primary} 18%, var(--color-surface))`
}
