/* eslint-disable local/no-hardcoded-color -- 标签颜色是业务数据（存在标签上），与主题无关 */
/**
 * 任务标签的配色：以标签颜色（没有时用默认绿）为基色生成 5 个相近色，按标签序号轮流取；文字按底色深浅取黑 / 白
 */
export const DEFAULT_TAG_COLOR = '#84C56A'

interface Hsl {
    h: number
    s: number
    l: number
}

function hexToHsl(hex: string): Hsl {
    const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
    if (!match) {
        return {h: 0, s: 0, l: 0}
    }
    const [r, g, b] = match.slice(1).map(part => parseInt(part, 16) / 255) as [number, number, number]
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const l = (max + min) / 2
    let h = 0
    let s = 0
    if (max !== min) {
        const d = max - min
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
        if (max === r) {
            h = (g - b) / d + (g < b ? 6 : 0)
        } else if (max === g) {
            h = (b - r) / d + 2
        } else {
            h = (r - g) / d + 4
        }
        h /= 6
    }
    return {h: Math.trunc(h * 360), s: Math.trunc(s * 100), l: Math.trunc(l * 100)}
}

function hslToHex(h: number, s: number, l: number): string {
    const sat = s / 100
    const light = l / 100
    const k = (n: number) => (n + h / 30) % 12
    const a = sat * Math.min(light, 1 - light)
    const f = (n: number) => light - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
    const hex = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0')
    return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`
}

/** 基色、更亮、更暗、色相 +30°、色相 -30° */
export function tagScheme(base: string): string[] {
    const {h, s, l} = hexToHsl(base)
    return [
        base,
        hslToHex(h, s, Math.min(l + 20, 100)),
        hslToHex(h, s, Math.max(l - 20, 0)),
        hslToHex((h + 30) % 360, s, l),
        hslToHex((h + 330) % 360, s, l),
    ]
}

/** 深色底（亮度 < 128） */
export function isDarkColor(hex: string): boolean {
    const match = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
    if (!match) {
        return true
    }
    const [r, g, b] = match.slice(1).map(part => parseInt(part, 16)) as [number, number, number]
    return (r * 299 + g * 587 + b * 114) >> 10 < 128
}

/** 第 index 个标签的底色和文字色 */
export function tagStyle(color: string | null | undefined, index: number): {backgroundColor: string, color: string} {
    let background = tagScheme(color || DEFAULT_TAG_COLOR)[index % 5]!
    if (color && (background === '#ffffff' || background === '#000000')) {
        background = color
    }
    return {backgroundColor: background, color: isDarkColor(background) ? '#ffffff' : '#000000'}
}
