/**
 * 徽标的颜色与数字显示，DooBadge、DooTabPane 共用
 */

/** danger 红色未读、primary 主色、info 蓝色、neutral 灰色计数 */
export type BadgeType = 'danger' | 'primary' | 'info' | 'neutral'

/** 徽标文字：有 text 用 text；count 为 0 不显示（返回 ''），超过 max 显示 max+ */
export function badgeText(count: number, max: number, text?: string): string {
    if (text) {
        return text
    }
    if (count <= 0) {
        return ''
    }
    return count > max ? `${max}+` : `${count}`
}
