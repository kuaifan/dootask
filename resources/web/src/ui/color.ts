/* eslint-disable local/no-hardcoded-color -- 颜色预设是业务数据，与主题无关 */
/**
 * 颜色选择的数据：预设色、系统取色器色块的彩虹底、色值规整
 */

/** 预设色（同旧版推荐色，去掉白色） */
export const COLOR_PRESETS = [
    '#2d8cf0', '#19be6b', '#ff9900', '#ed4014', '#00b5ff', '#19c919', '#f9e31c', '#ea1a1a',
    '#9b1dea', '#00c2b1', '#ac7a33', '#1d35ea', '#8bc34a', '#f16b62', '#ea4ca3', '#0d94aa',
    '#febd79', '#5d4037', '#00bcd4', '#f06292', '#cddc39', '#607d8b', '#000000',
]

/** 「更多颜色」格子的彩虹底 */
export const HUE_GRADIENT = 'conic-gradient(#f44336, #ff9800, #ffeb3b, #4caf50, #00bcd4, #2196f3, #9c27b0, #f44336)'

/** 系统取色器没有值时的初始色 */
export const NATIVE_FALLBACK = '#000000'

/** #abc / abc / #aabbcc / aabbcc → #aabbcc，其它返回 '' */
export function normalizeHex(text: string | null | undefined): string {
    const match = `${text ?? ''}`.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i)
    if (!match) {
        return ''
    }
    const hex = match[1]!.length === 3 ? match[1]!.replace(/./g, c => c + c) : match[1]!
    return `#${hex.toLowerCase()}`
}
